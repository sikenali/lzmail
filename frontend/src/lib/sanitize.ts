import DOMPurify from 'dompurify'

export function sanitizeHTML(html: string): string {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    // 剥离文档级/全局元素：<style> 会被浏览器全局应用——邮件自带 CSS 的
    // h1/p/div/table 等选择器会命中宿主页面（标题/卡片/侧栏），导致选不同邮件
    // （如 12306）时整个页面布局坐标变化。link/meta/base 同理作用于文档；
    // body/html/head/title 避免属性合并到真实文档。DOMPurify 默认 FORBID_CONTENTS
    // 含 style，故其 CSS 文本也会一并移除，不会作为可见文字残留。
    FORBID_TAGS: ['script', 'form', 'input', 'button', 'iframe', 'object', 'embed',
      'style', 'link', 'meta', 'base', 'body', 'html', 'head', 'title'],
    // 剥离 class/id：邮件 HTML 的 class 会命中宿主全局 CSS（如 .card/.preview-card），
    // 造成不同邮件样式串扰。inline style 保留（只作用于元素自身）。
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur',
      'class', 'id'],
    // 保留 inline style 及邮件常用排版属性（table 布局：align/border/colspan 等）
    ADD_ATTR: ['style'],
    ALLOWED_ATTR: ['style', 'src', 'href', 'alt', 'title', 'width', 'height', 'target', 'rel',
      'bgcolor', 'color', 'face', 'size',
      'align', 'valign', 'border', 'cellpadding', 'cellspacing', 'colspan', 'rowspan',
      'dir', 'lang', 'role', 'type', 'name', 'start', 'reversed', 'span'],
  })
}
