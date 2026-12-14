<template>
  <div class="app-shell">
    <aside class="app-side">
      <h1 class="app-title">文物修复现场记录</h1>
      <nav class="nav-list">
        <RouterLink v-for="item in navItems" :key="item.path" :to="item.path" class="nav-item">
          {{ item.label }}
        </RouterLink>
      </nav>
    </aside>
    <main class="app-main">
      <header class="app-head">
        <span class="head-desc">修复师用手机离线记录文物病害、工序与材料，联网后仍可核对本机留存的修复日志。</span>
      </header>
      <RouterView :key="$route.path" />
    </main>
  </div>
</template>

<script setup lang="ts">
const navItems = [{ label: "运营概览", path: "/" }, { label: "文物档案", path: "/object" }, { label: "病害登记", path: "/damage" }, { label: "修复方案", path: "/scheme" }, { label: "工序记录", path: "/step" }, { label: "材料使用", path: "/material" }, { label: "影像采集", path: "/photo" }, { label: "环境记录", path: "/microenv" }, { label: "位置记录", path: "/position" }, { label: "借展登记", path: "/borrow" }, { label: "专家复核", path: "/review" }, { label: "离线草稿", path: "/draft" }, { label: "交接班", path: "/shift" }, { label: "异常上报", path: "/incident" }, { label: "工具清单", path: "/tool" }, { label: "导出记录", path: "/exportlog" }, { label: "修复小结", path: "/summary" }, { label: "现场笔记", path: "/note" }, { label: "定位记录", path: "/tag" }, { label: "审计记录", path: "/audit" }, { label: "修复人员", path: "/member" }]
</script>
