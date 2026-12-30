<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ApiError } from '@/api/client'
import {
  bindNavidrome,
  createUser,
  listUsers,
  unbindNavidrome,
  updateUser,
  type ApiUser,
} from '@/api/auth'
import { authState, logout, setUser } from '@/stores/auth'
import { showToast } from '@/stores/ui'
import { useDesktop } from '@/composables/useDesktop'
import AppIcon from '@/components/AppIcon.vue'

defineOptions({ name: 'AdminUsersView' })

const router = useRouter()
const isDesktop = useDesktop()
const loggingOut = ref(false)

async function onLogout(): Promise<void> {
  if (loggingOut.value) return
  loggingOut.value = true
  let failed = false
  try {
    await logout()
  } catch {
    failed = true
  } finally {
    loggingOut.value = false
  }
  showToast(failed ? '退出请求失败，已清除本地登录状态' : '已退出登录')
  await router.replace({ name: 'login' })
}

const users = ref<ApiUser[]>([])
const loading = ref(false)
const loadError = ref('')

const creating = ref(false)
const createError = ref('')
const newUsername = ref('')
const newDisplayName = ref('')
const newPassword = ref('')

interface RowState {
  displayName: string
  password: string
  ndUsername: string
  ndApiKey: string
}

const rows = reactive<Record<number, RowState>>({})
const busy = reactive<Record<string, boolean>>({})
const rowErrors = reactive<Record<number, string>>({})

function ensureRows(list: ApiUser[]): void {
  for (const user of list) {
    if (!rows[user.id]) {
      rows[user.id] = {
        displayName: user.displayName,
        password: '',
        ndUsername: user.navidromeUsername ?? '',
        ndApiKey: '',
      }
    }
  }
}

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : '无法连接服务器，请稍后重试'
}

function isBusy(key: string): boolean {
  return Boolean(busy[key])
}

async function loadUsers(): Promise<void> {
  loading.value = true
  loadError.value = ''
  try {
    const list = await listUsers()
    ensureRows(list)
    users.value = list
  } catch (err) {
    loadError.value = errorMessage(err)
    showToast(loadError.value)
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  if (isDesktop.value) void loadUsers()
})

watch(isDesktop, (desktop) => {
  if (desktop && users.value.length === 0 && !loading.value) void loadUsers()
})

function replaceUser(updated: ApiUser): void {
  const idx = users.value.findIndex((u) => u.id === updated.id)
  if (idx >= 0) users.value[idx] = updated
  ensureRows([updated])
  if (updated.id === authState.user?.id) setUser(updated)
}

function failRow(id: number, message: string): void {
  rowErrors[id] = message
  showToast(message)
}

async function onCreate(): Promise<void> {
  if (creating.value) return
  createError.value = ''
  const username = newUsername.value.trim()
  const displayName = newDisplayName.value.trim()
  const password = newPassword.value

  if (!username) {
    createError.value = '用户名不能为空'
    showToast(createError.value)
    return
  }
  if (displayName.length > 40) {
    createError.value = '显示名不能超过 40 个字符'
    showToast(createError.value)
    return
  }
  if (password.length < 8) {
    createError.value = '初始密码至少需要 8 位'
    showToast(createError.value)
    return
  }
  if (password.length > 128) {
    createError.value = '密码不能超过 128 个字符'
    showToast(createError.value)
    return
  }

  creating.value = true
  try {
    await createUser(displayName ? { username, displayName, password } : { username, password })
    newUsername.value = ''
    newDisplayName.value = ''
    newPassword.value = ''
    showToast('已创建成员账号')
    await loadUsers()
  } catch (err) {
    createError.value = errorMessage(err)
    showToast(createError.value)
  } finally {
    creating.value = false
  }
}

async function onSaveDisplayName(user: ApiUser): Promise<void> {
  const key = `${user.id}:name`
  if (busy[key]) return
  rowErrors[user.id] = ''
  const name = rows[user.id].displayName.trim()
  if (name.length < 1 || name.length > 40) {
    failRow(user.id, '显示名长度需为 1–40 个字符')
    return
  }
  busy[key] = true
  try {
    const updated = await updateUser(user.id, { displayName: name })
    rows[user.id].displayName = updated.displayName
    replaceUser(updated)
    showToast('已更新显示名')
  } catch (err) {
    failRow(user.id, errorMessage(err))
  } finally {
    busy[key] = false
  }
}

async function onResetPassword(user: ApiUser): Promise<void> {
  const key = `${user.id}:password`
  if (busy[key]) return
  rowErrors[user.id] = ''
  const password = rows[user.id].password
  if (password.length < 8) {
    failRow(user.id, '新密码至少需要 8 位')
    return
  }
  if (password.length > 128) {
    failRow(user.id, '密码不能超过 128 个字符')
    return
  }
  busy[key] = true
  try {
    const updated = await updateUser(user.id, { password })
    rows[user.id].password = ''
    replaceUser(updated)
    showToast(user.id === authState.user?.id ? '密码已重置，请重新登录' : '密码已重置，该账号需重新登录')
  } catch (err) {
    failRow(user.id, errorMessage(err))
  } finally {
    busy[key] = false
  }
}

async function onToggleActive(user: ApiUser): Promise<void> {
  const key = `${user.id}:active`
  if (busy[key]) return
  if (user.id === authState.user?.id && user.active) {
    failRow(user.id, '不能停用自己的账号')
    return
  }
  rowErrors[user.id] = ''
  busy[key] = true
  try {
    const updated = await updateUser(user.id, { active: !user.active })
    replaceUser(updated)
    showToast(updated.active ? '已启用账号' : '已停用账号')
  } catch (err) {
    failRow(user.id, errorMessage(err))
  } finally {
    busy[key] = false
  }
}

async function onBind(user: ApiUser): Promise<void> {
  const key = `${user.id}:bind`
  if (busy[key]) return
  rowErrors[user.id] = ''
  const row = rows[user.id]
  const username = row.ndUsername.trim()
  const apiKey = row.ndApiKey.trim()
  if (!username) {
    failRow(user.id, 'Navidrome 用户名不能为空')
    return
  }
  if (!apiKey.startsWith('nds_') || apiKey.length <= 'nds_'.length) {
    failRow(user.id, 'API key 必须以 nds_ 开头')
    return
  }
  busy[key] = true
  try {
    const updated = await bindNavidrome(user.id, { username, apiKey })
    row.ndApiKey = ''
    row.ndUsername = updated.navidromeUsername ?? username
    replaceUser(updated)
    showToast('已绑定 Navidrome')
    await loadUsers()
  } catch (err) {
    failRow(user.id, errorMessage(err))
  } finally {
    busy[key] = false
  }
}

async function onUnbind(user: ApiUser): Promise<void> {
  const key = `${user.id}:unbind`
  if (busy[key]) return
  rowErrors[user.id] = ''
  busy[key] = true
  try {
    const updated = await unbindNavidrome(user.id)
    rows[user.id].ndApiKey = ''
    rows[user.id].ndUsername = ''
    replaceUser(updated)
    showToast('已解除 Navidrome 绑定')
  } catch (err) {
    failRow(user.id, errorMessage(err))
  } finally {
    busy[key] = false
  }
}

const totalCount = computed(() => users.value.length)
const activeCount = computed(() => users.value.filter((u) => u.active).length)
const boundCount = computed(() => users.value.filter((u) => u.hasNavidromeBinding).length)
</script>

<template>
  <div class="screen auth-screen admin-screen">
    <div class="ambient" aria-hidden="true"></div>

    <main v-if="isDesktop" class="content admin-content d-admin-content">
      <header class="d-admin-top">
        <div>
          <p class="eyebrow accent">ADMIN CONSOLE · PC ONLY</p>
          <h1 class="d-admin-title">家人账号管理</h1>
          <p class="d-admin-sub">创建家庭成员账号、重置密码、启用或停用账号，并为每位成员绑定 Navidrome 用户名与 API key。</p>
        </div>
        <div class="d-admin-top-actions">
          <button type="button" class="admin-btn" :disabled="loading" @click="loadUsers">
            <AppIcon name="i-sort" :size="16" />
            {{ loading ? '刷新中…' : '刷新列表' }}
          </button>
          <button type="button" class="admin-btn" :disabled="loggingOut" @click="onLogout">
            <AppIcon name="i-logout" :size="16" />
            {{ loggingOut ? '退出中…' : '退出登录' }}
          </button>
        </div>
      </header>

      <div class="d-admin-stats" aria-label="账号概览">
        <div class="d-admin-stat">
          <span class="d-admin-stat-ic"><AppIcon name="i-list" :size="20" /></span>
          <div><b>{{ totalCount }}</b><small>全部账号</small></div>
        </div>
        <div class="d-admin-stat">
          <span class="d-admin-stat-ic is-mint"><AppIcon name="i-check" :size="20" /></span>
          <div><b>{{ activeCount }}</b><small>启用中</small></div>
        </div>
        <div class="d-admin-stat">
          <span class="d-admin-stat-ic is-accent"><AppIcon name="i-headphones" :size="20" /></span>
          <div><b>{{ boundCount }}</b><small>已绑定 Navidrome</small></div>
        </div>
      </div>

      <p class="admin-note d-admin-note">这里可以创建和管理家人的账号，并为成员绑定 Navidrome。账号管理功能仅在 PC 端开放。</p>

      <div class="d-admin-grid">
        <aside class="d-admin-aside">
          <form class="auth-card admin-card d-admin-create" @submit.prevent="onCreate">
            <div class="auth-head">
              <p class="eyebrow accent">NEW MEMBER</p>
              <h2>创建成员</h2>
              <p class="auth-sub">新账号默认是普通成员，创建后可继续绑定 Navidrome。</p>
            </div>

            <label class="auth-field" for="admin-new-username">
              <span>用户名</span>
              <input
                id="admin-new-username"
                v-model="newUsername"
                name="username"
                type="text"
                autocomplete="off"
                autocapitalize="off"
                spellcheck="false"
                maxlength="40"
                placeholder="登录使用的用户名"
                :disabled="creating"
              />
            </label>

            <label class="auth-field" for="admin-new-display-name">
              <span>显示名（可选）</span>
              <input
                id="admin-new-display-name"
                v-model="newDisplayName"
                name="displayName"
                type="text"
                autocomplete="off"
                maxlength="40"
                placeholder="不填则使用用户名"
                :disabled="creating"
              />
            </label>

            <label class="auth-field" for="admin-new-password">
              <span>初始密码</span>
              <input
                id="admin-new-password"
                v-model="newPassword"
                name="password"
                type="password"
                autocomplete="new-password"
                placeholder="至少 8 位"
                :disabled="creating"
              />
            </label>
            <p class="form-hint">初始密码至少 8 位，可稍后在成员卡片中重置。</p>

            <p v-if="createError" class="auth-error" role="alert">{{ createError }}</p>

            <button type="submit" class="btn-primary auth-submit" :disabled="creating">
              {{ creating ? '创建中…' : '创建成员' }}
            </button>
          </form>

          <div class="d-admin-tips">
            <h3>操作说明</h3>
            <ul>
              <li>每位成员都需要先在 Navidrome 后台建号，再回到这里绑定。</li>
              <li>API key 以 <code>nds_</code> 开头，仅用于本次校验，不会保存在浏览器中。</li>
              <li>停用账号或重置密码会立即使该成员已有的登录会话失效。</li>
            </ul>
          </div>
        </aside>

        <section class="admin-list d-admin-list" aria-labelledby="admin-list-title">
          <div class="admin-list-head">
            <div>
              <p class="eyebrow accent">MEMBERS</p>
              <h2 id="admin-list-title" class="admin-list-title">成员列表</h2>
            </div>
            <span class="sec-note">共 {{ totalCount }} 位</span>
          </div>

          <p v-if="loadError" class="auth-error admin-load-error" role="alert">{{ loadError }}</p>

          <p v-if="loading && users.length === 0" class="admin-loading">正在加载成员…</p>
          <p v-else-if="!loading && !loadError && users.length === 0" class="admin-loading">
            还没有其他成员，先创建一个吧。
          </p>

          <article v-for="user in users" :key="user.id" class="admin-user d-admin-user">
            <header class="admin-user-head d-admin-user-head">
              <div class="d-admin-user-id">
                <span class="d-admin-user-avatar" aria-hidden="true">{{ (user.displayName || user.username).slice(0, 1) }}</span>
                <div class="admin-user-id">
                  <h3>{{ user.displayName || user.username }}</h3>
                  <p>@{{ user.username }}</p>
                </div>
              </div>
              <div class="admin-tags">
                <span class="meta-tag" :class="{ 'is-accent': user.role === 'admin' }">
                  {{ user.role === 'admin' ? '管理员' : '成员' }}
                </span>
                <span class="meta-tag" :class="{ 'is-danger': !user.active }">
                  {{ user.active ? '已启用' : '已停用' }}
                </span>
                <span class="meta-tag" :class="{ 'is-accent': user.hasNavidromeBinding }">
                  {{ user.hasNavidromeBinding ? (user.navidromeUsername || '已绑定') : '未绑定' }}
                </span>
              </div>
            </header>

            <p v-if="user.id === authState.user?.id" class="admin-self-note">
              这是你当前登录的账号，不能停用自己。
            </p>

            <p v-if="rowErrors[user.id]" class="auth-error" role="alert">{{ rowErrors[user.id] }}</p>

            <div class="d-admin-user-fields">
              <form class="admin-group" @submit.prevent="onSaveDisplayName(user)">
                <label class="admin-field" :for="`admin-name-${user.id}`">
                  <span>显示名</span>
                  <div class="admin-inline">
                    <input
                      :id="`admin-name-${user.id}`"
                      v-model="rows[user.id].displayName"
                      class="form-input"
                      type="text"
                      autocomplete="off"
                      maxlength="40"
                      :disabled="isBusy(`${user.id}:name`)"
                    />
                    <button type="submit" class="admin-btn" :disabled="isBusy(`${user.id}:name`)">
                      {{ isBusy(`${user.id}:name`) ? '保存中…' : '保存' }}
                    </button>
                  </div>
                </label>
              </form>

              <form class="admin-group" @submit.prevent="onResetPassword(user)">
                <label class="admin-field" :for="`admin-pass-${user.id}`">
                  <span>重置密码</span>
                  <div class="admin-inline">
                    <input
                      :id="`admin-pass-${user.id}`"
                      v-model="rows[user.id].password"
                      class="form-input"
                      type="password"
                      autocomplete="new-password"
                      placeholder="新密码（至少 8 位）"
                      :disabled="isBusy(`${user.id}:password`)"
                    />
                    <button type="submit" class="admin-btn" :disabled="isBusy(`${user.id}:password`)">
                      {{ isBusy(`${user.id}:password`) ? '重置中…' : '重置' }}
                    </button>
                  </div>
                </label>
                <p class="form-hint">重置后该账号的现有登录会话会失效。</p>
              </form>

              <div class="admin-group">
                <span class="form-label">账号状态</span>
                <div class="admin-actions">
                  <button
                    type="button"
                    class="admin-btn"
                    :class="user.active ? 'is-danger' : 'is-accent'"
                    :disabled="isBusy(`${user.id}:active`) || (user.id === authState.user?.id && user.active)"
                    @click="onToggleActive(user)"
                  >
                    {{ isBusy(`${user.id}:active`) ? '处理中…' : user.active ? '停用账号' : '启用账号' }}
                  </button>
                  <button
                    v-if="user.hasNavidromeBinding"
                    type="button"
                    class="admin-btn is-danger"
                    :disabled="isBusy(`${user.id}:unbind`)"
                    @click="onUnbind(user)"
                  >
                    {{ isBusy(`${user.id}:unbind`) ? '解绑中…' : '解除 Navidrome 绑定' }}
                  </button>
                </div>
                <p class="form-hint">停用后该成员无法登录，已有会话会立即失效。</p>
              </div>

              <form class="admin-group d-admin-bind" @submit.prevent="onBind(user)">
                <span class="form-label">
                  Navidrome 绑定{{ user.hasNavidromeBinding ? '（重新绑定）' : '' }}
                </span>
                <div class="d-admin-bind-row">
                  <label class="admin-field" :for="`admin-nd-user-${user.id}`">
                    <span>Navidrome 用户名</span>
                    <input
                      :id="`admin-nd-user-${user.id}`"
                      v-model="rows[user.id].ndUsername"
                      class="form-input"
                      type="text"
                      autocomplete="off"
                      autocapitalize="off"
                      spellcheck="false"
                      placeholder="Navidrome 登录用户名"
                      :disabled="isBusy(`${user.id}:bind`)"
                    />
                  </label>
                  <label class="admin-field" :for="`admin-nd-key-${user.id}`">
                    <span>API key</span>
                    <div class="admin-inline">
                      <input
                        :id="`admin-nd-key-${user.id}`"
                        v-model="rows[user.id].ndApiKey"
                        class="form-input"
                        type="password"
                        autocomplete="off"
                        autocapitalize="off"
                        spellcheck="false"
                        placeholder="nds_ 开头的 API key"
                        :disabled="isBusy(`${user.id}:bind`)"
                      />
                      <button type="submit" class="admin-btn is-accent" :disabled="isBusy(`${user.id}:bind`)">
                        {{ isBusy(`${user.id}:bind`) ? '绑定中…' : user.hasNavidromeBinding ? '重新绑定' : '绑定' }}
                      </button>
                    </div>
                  </label>
                </div>
                <p class="form-hint">API key 仅用于本次校验，不会保存到浏览器，也不会显示在地址栏中。</p>
              </form>
            </div>
          </article>
        </section>
      </div>
    </main>

    <div v-else class="admin-desktop-only">
      <AppIcon name="i-headphones" :size="28" />
      <b>账号管理功能请在电脑端使用</b>
      <p>请使用宽度不小于 1024px 的电脑浏览器打开本页面。</p>
      <button type="button" class="admin-btn" :disabled="loggingOut" @click="onLogout">
        {{ loggingOut ? '退出中…' : '退出登录' }}
      </button>
    </div>
  </div>
</template>
