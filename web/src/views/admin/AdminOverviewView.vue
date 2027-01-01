<script setup lang="ts">
import { computed, onMounted } from 'vue'
import AppIcon from '@/components/AppIcon.vue'
import { ensureUsers, loadUsers, usersState } from '@/stores/users'

defineOptions({ name: 'AdminOverviewView' })

const users = computed(() => usersState.users)
const loading = computed(() => usersState.loading)
const totalCount = computed(() => users.value.length)
const activeCount = computed(() => users.value.filter((u) => u.active).length)
const boundCount = computed(() => users.value.filter((u) => u.hasNavidromeBinding).length)

onMounted(() => {
  void ensureUsers()
})
</script>

<template>
  <main class="admin-content">
    <div class="admin-toolbar">
      <p class="admin-page-desc">
        管理家庭成员的账号与 Navidrome 绑定。成员使用原生客户端登录并播放音乐前，需要先为其完成 Navidrome 绑定。
      </p>
      <button type="button" class="admin-btn" :disabled="loading" @click="loadUsers">
        <AppIcon name="i-sort" :size="14" />
        {{ loading ? '刷新中…' : '刷新数据' }}
      </button>
    </div>

    <div class="admin-stats" aria-label="账号概览">
      <div class="admin-stat">
        <div class="admin-stat-meta">
          <small>全部账号</small>
          <b>{{ totalCount }}</b>
        </div>
        <span class="admin-stat-ic"><AppIcon name="i-list" :size="18" /></span>
      </div>
      <div class="admin-stat">
        <div class="admin-stat-meta">
          <small>启用中</small>
          <b>{{ activeCount }}</b>
        </div>
        <span class="admin-stat-ic is-mint"><AppIcon name="i-check" :size="18" /></span>
      </div>
      <div class="admin-stat">
        <div class="admin-stat-meta">
          <small>已绑定 Navidrome</small>
          <b>{{ boundCount }}</b>
        </div>
        <span class="admin-stat-ic is-accent"><AppIcon name="i-headphones" :size="18" /></span>
      </div>
    </div>

    <div class="admin-overview-grid">
      <section class="admin-panel">
        <div class="admin-panel-head">
          <h2>家人账号</h2>
          <p>创建家庭成员账号，修改显示名、重置密码或启用 / 停用账号。</p>
        </div>
        <div class="admin-panel-body">
          <span class="admin-stat-meta">
            <small>当前账号数</small>
            <b>{{ totalCount }}</b>
          </span>
          <RouterLink class="admin-btn is-primary" :to="{ name: 'admin-users' }">
            <AppIcon name="i-list" :size="14" />
            进入账号管理
          </RouterLink>
        </div>
      </section>

      <section class="admin-panel">
        <div class="admin-panel-head">
          <h2>Navidrome 绑定</h2>
          <p>为每位成员绑定其 Navidrome 用户名与 API key，绑定前会校验凭据。</p>
        </div>
        <div class="admin-panel-body">
          <span class="admin-stat-meta">
            <small>已绑定 / 全部</small>
            <b>{{ boundCount }} / {{ totalCount }}</b>
          </span>
          <RouterLink class="admin-btn is-primary" :to="{ name: 'admin-navidrome' }">
            <AppIcon name="i-link" :size="14" />
            进入 Navidrome 绑定
          </RouterLink>
        </div>
      </section>

      <section class="admin-panel admin-tips">
        <div class="admin-panel-head">
          <h2>操作说明</h2>
        </div>
        <div class="admin-panel-body">
          <ul>
            <li>每位成员都需要先在 Navidrome 后台建号，再回到「Navidrome 绑定」中绑定。</li>
            <li>API key 以 <code>nds_</code> 开头，仅用于本次校验，不会保存在浏览器中。</li>
            <li>停用账号或重置密码会立即使该成员已有的登录会话失效。</li>
          </ul>
        </div>
      </section>
    </div>
  </main>
</template>
