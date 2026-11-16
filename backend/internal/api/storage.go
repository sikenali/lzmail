package api

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// anchorPath 将请求路径锚定到 allowed root 内，防止任意目录遍历读取。
func anchorPath(root, p string) (string, error) {
	rootAbs, err := filepath.Abs(root)
	if err != nil {
		return "", err
	}
	abs, err := filepath.Abs(p)
	if err != nil {
		return "", err
	}
	if abs != rootAbs && !strings.HasPrefix(abs, rootAbs+string(os.PathSeparator)) {
		return "", fmt.Errorf("path outside allowed root")
	}
	return abs, nil
}

// anchorInArchive 允许在「当前生效的归档根目录」或「已保存但需重启才生效的自定义归档路径」内浏览。
// 后者是为了让存储面板在改完归档路径后能立即预览新目录，而不是直接返回 400。
func (h *Handler) anchorInArchive(p string) (string, error) {
	if resolved, err := anchorPath(h.archiveDir, p); err == nil {
		return resolved, nil
	}
	if all, err := h.settings.GetAll(); err == nil {
		if next := strings.TrimSpace(all["archive_path"]); next != "" {
			if resolved, err := anchorPath(next, p); err == nil {
				return resolved, nil
			}
		}
	}
	return "", fmt.Errorf("path outside allowed root")
}

type DirEntry struct {
	Name    string     `json:"name"`
	IsDir   bool       `json:"is_dir"`
	Path    string     `json:"path"`
	Subdirs []DirEntry `json:"subdirs,omitempty"`
}

type TreeEntry struct {
	Name     string      `json:"name"`
	IsDir    bool        `json:"is_dir"`
	Path     string      `json:"path"`
	Children []TreeEntry `json:"children,omitempty"`
	// FileCount 是该目录子树内 .eml 文件的总数（只统计，不枚举文件）。
	FileCount int `json:"file_count"`
}

const (
	treeMaxDepth = 6
	// treeMaxDirs 仅作「目录节点」数量安全上限，与邮件数无关；聚合预览不再枚举 .eml 文件。
	treeMaxDirs = 5000
)

// internalDirNames 是每个账号下不属于邮件「年/月」组织方式的内部存储目录，预览时跳过。
var internalDirNames = map[string]bool{
	"attachments":   true,
	"inline_images": true,
}

func (h *Handler) handleListStorageDirs(w http.ResponseWriter, r *http.Request) {
	basePath := r.URL.Query().Get("path")
	if basePath == "" {
		basePath = h.archiveDir
	}
	resolved, err := h.anchorInArchive(basePath)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	basePath = resolved

	info, err := os.Stat(basePath)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "path not accessible: " + err.Error()})
		return
	}
	if !info.IsDir() {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "path is not a directory"})
		return
	}

	entries, err := os.ReadDir(basePath)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}

	sort.Slice(entries, func(i, j int) bool {
		if entries[i].IsDir() != entries[j].IsDir() {
			return entries[i].IsDir()
		}
		return strings.ToLower(entries[i].Name()) < strings.ToLower(entries[j].Name())
	})

	result := make([]DirEntry, 0)
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".") {
			continue
		}
		entry := DirEntry{
			Name:  e.Name(),
			IsDir: e.IsDir(),
			Path:  filepath.Join(basePath, e.Name()),
			// 空目录也要返回 [] 而不是 null：前端 dirEntries.length 会直接崩掉整页
			Subdirs: []DirEntry{},
		}
		if e.IsDir() {
			subs, _ := os.ReadDir(entry.Path)
			for _, s := range subs {
				if s.IsDir() && !strings.HasPrefix(s.Name(), ".") {
					entry.Subdirs = append(entry.Subdirs, DirEntry{
						Name:  s.Name(),
						IsDir: true,
						Path:  filepath.Join(entry.Path, s.Name()),
					})
				}
			}
			sort.Slice(entry.Subdirs, func(i, j int) bool {
				return strings.ToLower(entry.Subdirs[i].Name) < strings.ToLower(entry.Subdirs[j].Name)
			})
		}
		result = append(result, entry)
	}

	writeJSON(w, http.StatusOK, map[string]interface{}{
		"path":    basePath,
		"entries": result,
	})
}

// buildSummaryNode 递归构建「账号→年→月」聚合目录树：只遍历目录、统计 .eml 计数，
// 不枚举 .eml 文件本身，因此节点数只跟目录数相关、与邮件数无关，预览永不因邮件多而截断。
func buildSummaryNode(basePath string, depth int, budget *int) TreeEntry {
	node := TreeEntry{
		Name:     filepath.Base(basePath),
		IsDir:    true,
		Path:     basePath,
		Children: []TreeEntry{},
	}
	if depth > treeMaxDepth || *budget <= 0 {
		return node
	}
	entries, err := os.ReadDir(basePath)
	if err != nil {
		return node
	}

	dirs := make([]os.DirEntry, 0)
	for _, e := range entries {
		if e.IsDir() {
			name := e.Name()
			if strings.HasPrefix(name, ".") || internalDirNames[name] {
				continue
			}
			dirs = append(dirs, e)
			continue
		}
		if strings.HasSuffix(e.Name(), ".eml") {
			node.FileCount++
		}
	}
	sort.Slice(dirs, func(i, j int) bool {
		return strings.ToLower(dirs[i].Name()) < strings.ToLower(dirs[j].Name())
	})

	for _, e := range dirs {
		if *budget <= 0 {
			break
		}
		*budget--
		child := buildSummaryNode(filepath.Join(basePath, e.Name()), depth+1, budget)
		node.FileCount += child.FileCount
		node.Children = append(node.Children, child)
	}
	return node
}

func (h *Handler) handleStorageTree(w http.ResponseWriter, r *http.Request) {
	basePath := r.URL.Query().Get("path")
	if basePath == "" {
		basePath = h.archiveDir
	}
	resolved, err := h.anchorInArchive(basePath)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	basePath = resolved

	info, err := os.Stat(basePath)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "path not accessible: " + err.Error()})
		return
	}
	if !info.IsDir() {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "path is not a directory"})
		return
	}

	budget := treeMaxDirs
	root := buildSummaryNode(basePath, 1, &budget)

	writeJSON(w, http.StatusOK, map[string]interface{}{
		"path": basePath,
		"root": root,
	})
}
