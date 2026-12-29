package api

import (
	"os"
	"path/filepath"
	"testing"
)

func writeFile(t *testing.T, path string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("raw"), 0644); err != nil {
		t.Fatal(err)
	}
}

func TestBuildSummaryNode(t *testing.T) {
	root := t.TempDir()
	// 账号1：2026/12 三封、2025/01 一封；内部目录 attachments/inline_images 各一个文件。
	writeFile(t, filepath.Join(root, "1", "2026", "12", "7.eml"))
	writeFile(t, filepath.Join(root, "1", "2026", "12", "8.eml"))
	writeFile(t, filepath.Join(root, "1", "2026", "12", "9.eml"))
	writeFile(t, filepath.Join(root, "1", "2025", "01", "6.eml"))
	writeFile(t, filepath.Join(root, "1", "attachments", "a.bin"))
	writeFile(t, filepath.Join(root, "1", "inline_images", "b.png"))
	// 账号2：2024/12 一封。
	writeFile(t, filepath.Join(root, "2", "2024", "12", "1.eml"))
	// 顶层散文件应被忽略。
	writeFile(t, filepath.Join(root, "loose.eml"))

	budget := treeMaxDirs
	node := buildSummaryNode(root, 1, &budget)

	if node.Name != filepath.Base(root) {
		t.Fatalf("root name = %q, want %q", node.Name, filepath.Base(root))
	}
	if len(node.Children) != 2 {
		t.Fatalf("root children = %d, want 2 (accounts 1,2)", len(node.Children))
	}

	acc1 := node.Children[0]
	if acc1.Name != "1" || acc1.FileCount != 4 {
		t.Fatalf("account 1 = %q count=%d, want count 4", acc1.Name, acc1.FileCount)
	}
	// 内部目录不应出现在邮件树中。
	for _, c := range acc1.Children {
		if c.Name == "attachments" || c.Name == "inline_images" {
			t.Fatalf("internal dir %q should be skipped", c.Name)
		}
	}
	if len(acc1.Children) != 2 {
		t.Fatalf("account 1 children = %d, want 2 (years 2025,2026)", len(acc1.Children))
	}
	// 年份升序。
	if acc1.Children[0].Name != "2025" || acc1.Children[1].Name != "2026" {
		t.Fatalf("account 1 years = %s,%s want 2025,2026", acc1.Children[0].Name, acc1.Children[1].Name)
	}
	if acc1.Children[0].FileCount != 1 || acc1.Children[1].FileCount != 3 {
		t.Fatalf("year counts = %d,%d want 1,3", acc1.Children[0].FileCount, acc1.Children[1].FileCount)
	}
	// 2026/12 月份计数。
	dec := acc1.Children[1].Children[0]
	if dec.Name != "12" || dec.FileCount != 3 {
		t.Fatalf("month 12 count = %d, want 3", dec.FileCount)
	}
	// 月份没有子目录（文件不枚举）。
	if len(dec.Children) != 0 {
		t.Fatalf("month children = %d, want 0 (files not enumerated)", len(dec.Children))
	}

	acc2 := node.Children[1]
	if acc2.Name != "2" || acc2.FileCount != 1 {
		t.Fatalf("account 2 = %q count=%d, want count 1", acc2.Name, acc2.FileCount)
	}
}
