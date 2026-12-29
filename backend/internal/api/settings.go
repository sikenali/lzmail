package api

import (
	"net/http"
	"os"
	"path/filepath"
)

// allowedSettingsKeys 允许客户端更新的设置键白名单
var allowedSettingsKeys = map[string]bool{
	"language":              true,
	"font_size":             true,
	"mail_density":          true,
	"layout_density":        true,
	"nav_mode":              true,
	"theme":                 true,
	"accent_color":          true,
	"animations":            true,
	"archive_path":          true,
	"auto_cleanup_days":     true,
	"proxy_mode":            true,
	"proxy_proto":           true,
	"proxy_host":            true,
	"proxy_port":            true,
	"ai_api_keys":           true,
	"ai_selected_model":     true,
	"ai_temperature":        true,
	"ai_max_tokens":         true,
	"nav_sidebar_collapsed": true,
	"nav_sidebar_width":     true,
}

func (h *Handler) handleGetSettings(w http.ResponseWriter, r *http.Request) {
	settings, err := h.settings.GetAll()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	// 向客户端暴露实际归档根目录（Linux 部署 box 的 ARCHIVE_DIR），
	// 供存储页展示真实路径与目录树（避免前端用浏览器推算的假路径）。
	settings["archive_dir"] = h.archiveDir
	// 未设置自定义归档路径时，默认使用服务端实际根目录
	if _, has := settings["archive_path"]; !has || settings["archive_path"] == "" {
		settings["archive_path"] = h.archiveDir
	}
	// 返回代理配置：无显式设置的存量用户保留兼容，新用户默认不使用代理
	if settings["proxy_mode"] == "" {
		settings["proxy_mode"] = "none"
	}
	if settings["proxy_proto"] == "" {
		settings["proxy_proto"] = "http"
	}
	if settings["proxy_port"] == "" {
		settings["proxy_port"] = "1080"
	}
	writeJSON(w, http.StatusOK, settings)
}

func (h *Handler) handleUpdateSettings(w http.ResponseWriter, r *http.Request) {
	var body map[string]string
	if err := readJSON(w, r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request"})
		return
	}
	// 过滤掉未授权的 key
	filtered := make(map[string]string)
	for k, v := range body {
		if allowedSettingsKeys[k] {
			filtered[k] = v
		}
	}
	if len(filtered) == 0 {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
		return
	}
	// archive_path：自动创建目录并验证可写
	if p, ok := filtered["archive_path"]; ok && p != "" {
		if info, err := os.Stat(p); err == nil && info.IsDir() {
			// 目录已存在，验证可写性
			if _, err := os.Stat(filepath.Join(p, ".writetest")); err != nil {
				if f, err := os.CreateTemp(p, "lzmail-test-*.tmp"); err == nil {
					f.Close(); os.Remove(f.Name())
				} else {
					writeJSON(w, http.StatusBadRequest, map[string]string{"error": "归档目录不可写：" + p})
					return
				}
			}
		} else {
			// 目录不存在，自动创建
			if err := os.MkdirAll(p, 0755); err != nil {
				writeJSON(w, http.StatusBadRequest, map[string]string{"error": "无法创建归档目录：" + p})
				return
			}
		}
	}
	if err := h.settings.SetBatch(filtered); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}
