<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { createUser, updateUser, type ApiUser } from '@/api/auth'
import { authState } from '@/stores/auth'
import { ensureUsers, errorMessage, loadUsers, replaceUser, usersState } from '@/stores/users'
import { showToast } from '@/stores/ui'
import AppIcon from '@/components/AppIcon.vue'

defineOptions({ name: 'AdminUsersView' })

const users = computed(() => usersState.users)
const loading = computed(() => usersState.loading)
const loadError = computed(() => usersState.error)

const creating = ref(false)
const createError = ref('')
const newUsername = ref('')
const newDisplayName = ref('')
const newPassword = ref('')
const createDialog = ref<HTMLDialogElement | null>(null)

function openCreate(): void {
  createError.value = ''
  createDialog.value?.showModal()
}

function closeCreate(): void {
  createDialog.value?.close()
}

interface RowState {
  displayName: string
  password: string
}

const rows = reactive<Record<number, RowState>>({})
const busy = reactive<Record<string, boolean>>({})
const rowErrors = reactive<Record<number, string>>({})
const expandedId = ref<number | null>(null)

function toggleEdit(id: number): void {
  expandedId.value = expandedId.value === id ? null : id
}

function ensureRows(list: ApiUser[]): void {
  for (const user of list) {
    if (!rows[user.id]) {
      rows[user.id] = { displayName: user.displayName, password: '' }
    }
  }
}

watch(
  () => usersState.users,
  (list) => ensureRows(list),
  { immediate: true },
)

onMounted(() => {
  void ensureUsers()
})

function isBusy(key: string): boolean {
  return Boolean(busy[key])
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
    closeCreate()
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
</script>

<template>
  <main class="admin-content">
    <div class="admin-toolbar">
      <p class="admin-page-desc">
        创建家庭成员账号、修改显示名、重置密码、启用或停用账号。Navidrome 绑定请前往「Navidrome 绑定」。
      </p>
      <div class="admin-toolbar-actions">
        <button type="button" class="admin-btn" :disabled="loading" @click="loadUsers">
          <AppIcon name="i-sort" :size="14" />
          {{ loading ? '刷新中…' : '刷新列表' }}
        </button>
        <button type="button" class="admin-btn is-primary" @click="openCreate">
          <AppIcon name="i-plus" :size="14" />
          创建成员
        </button>
      </div>
    </div>

    <section class="admin-panel admin-list-panel" aria-labelledby="admin-list-title">
      <div class="admin-panel-head admin-list-head">
        <div>
          <h2 id="admin-list-title">成员列表</h2>
          <p>共 {{ users.length }} 位成员</p>
        </div>
      </div>

      <div class="admin-panel-body">
        <p v-if="loadError" class="admin-alert is-error" role="alert">{{ loadError }}</p>

        <p v-if="loading && users.length === 0" class="admin-empty">正在加载成员…</p>
        <p v-else-if="!loading && !loadError && users.length === 0" class="admin-empty">
          暂无成员，点击右上角「创建成员」添加。
        </p>

        <div v-else class="admin-table-wrap">
          <table class="admin-table">
            <thead>
              <tr>
                <th>用户</th>
                <th>角色</th>
                <th>状态</th>
                <th>Navidrome</th>
                <th class="admin-th-actions">操作</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="user in users" :key="user.id">
                <tr class="admin-tr">
                  <td>
                    <div class="admin-cell-user">
                      <span class="admin-user-avatar" aria-hidden="true">
                        {{ (user.displayName || user.username).slice(0, 1) }}
                      </span>
                      <div class="admin-user-meta">
                        <h3>{{ user.displayName || user.username }}</h3>
                        <p>@{{ user.username }}</p>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span class="admin-tag" :class="{ 'is-accent': user.role === 'admin' }">
                      {{ user.role === 'admin' ? '管理员' : '成员' }}
                    </span>
                  </td>
                  <td>
                    <span class="admin-tag" :class="{ 'is-danger': !user.active }">
                      {{ user.active ? '已启用' : '已停用' }}
                    </span>
                  </td>
                  <td>
                    <span class="admin-tag" :class="{ 'is-accent': user.hasNavidromeBinding }">
                      {{ user.hasNavidromeBinding ? (user.navidromeUsername || '已绑定') : '未绑定' }}
                    </span>
                  </td>
                  <td>
                    <div class="admin-row-actions">
                      <button type="button" class="admin-btn is-sm" @click="toggleEdit(user.id)">
                        {{ expandedId === user.id ? '收起' : '编辑' }}
                      </button>
                      <button
                        type="button"
                        class="admin-btn is-sm"
                        :class="user.active ? 'is-danger' : 'is-accent'"
                        :disabled="isBusy(`${user.id}:active`) || (user.id === authState.user?.id && user.active)"
                        @click="onToggleActive(user)"
                      >
                        {{ isBusy(`${user.id}:active`) ? '处理中…' : user.active ? '停用' : '启用' }}
                      </button>
                    </div>
                  </td>
                </tr>

                <tr v-if="rowErrors[user.id]" class="admin-tr-error">
                  <td colspan="5">
                    <p class="admin-alert is-error" role="alert">{{ rowErrors[user.id] }}</p>
                  </td>
                </tr>

                <tr v-if="expandedId === user.id" class="admin-tr-detail">
                  <td colspan="5">
                    <div class="admin-detail">
                      <p v-if="user.id === authState.user?.id" class="admin-self-note">
                        这是你当前登录的账号，不能停用自己。
                      </p>
                      <div class="admin-detail-grid">
                        <form class="admin-group" @submit.prevent="onSaveDisplayName(user)">
                          <label class="admin-field" :for="`admin-name-${user.id}`">
                            <span class="admin-label">显示名</span>
                            <div class="admin-inline">
                              <input
                                :id="`admin-name-${user.id}`"
                                v-model="rows[user.id].displayName"
                                class="admin-input"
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
                            <span class="admin-label">重置密码</span>
                            <div class="admin-inline">
                              <input
                                :id="`admin-pass-${user.id}`"
                                v-model="rows[user.id].password"
                                class="admin-input"
                                type="password"
                                autocomplete="new-password"
                                placeholder="新密码（至少 8 位）"
                                :disabled="isBusy(`${user.id}:password`)"
                              />
                              <button type="submit" class="admin-btn" :disabled="isBusy(`${user.id}:password`)">
                                {{ isBusy(`${user.id}:password`) ? '重置中…' : '重置' }}
                              </button>
                            </div>
                            <span class="admin-hint">重置后该账号的现有登录会话会失效。</span>
                          </label>
                        </form>
                      </div>
                      <p class="admin-hint">停用账号后该成员无法登录，已有会话会立即失效。</p>
                    </div>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <div class="admin-panel admin-tips admin-tips-wide">
      <div class="admin-panel-head">
        <h2>操作说明</h2>
      </div>
      <div class="admin-panel-body">
        <ul>
          <li>停用账号或重置密码会立即使该成员已有的登录会话失效。</li>
          <li>不能停用当前登录的管理员账号。</li>
          <li>成员的 Navidrome 用户名与 API key 在「Navidrome 绑定」中管理。</li>
        </ul>
      </div>
    </div>

    <dialog ref="createDialog" class="admin-dialog" aria-labelledby="create-dialog-title" @close="createError = ''">
      <form class="admin-dialog-form" @submit.prevent="onCreate">
        <header class="admin-dialog-head">
          <h2 id="create-dialog-title">创建成员</h2>
          <button type="button" class="admin-dialog-close" aria-label="关闭" :disabled="creating" @click="closeCreate">
            <AppIcon name="i-close" :size="16" />
          </button>
        </header>

        <div class="admin-dialog-body">
          <p class="admin-page-desc">新账号默认为普通成员，创建后可继续绑定 Navidrome。</p>

          <label class="admin-field" for="admin-new-username">
            <span class="admin-label">用户名</span>
            <input
              id="admin-new-username"
              v-model="newUsername"
              class="admin-input"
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

          <label class="admin-field" for="admin-new-display-name">
            <span class="admin-label">显示名（可选）</span>
            <input
              id="admin-new-display-name"
              v-model="newDisplayName"
              class="admin-input"
              name="displayName"
              type="text"
              autocomplete="off"
              maxlength="40"
              placeholder="不填则使用用户名"
              :disabled="creating"
            />
          </label>

          <label class="admin-field" for="admin-new-password">
            <span class="admin-label">初始密码</span>
            <input
              id="admin-new-password"
              v-model="newPassword"
              class="admin-input"
              name="password"
              type="password"
              autocomplete="new-password"
              placeholder="至少 8 位"
              :disabled="creating"
            />
            <span class="admin-hint">初始密码至少 8 位，可稍后在成员列表中重置。</span>
          </label>

          <p v-if="createError" class="admin-alert is-error" role="alert">{{ createError }}</p>
        </div>

        <footer class="admin-dialog-foot">
          <button type="button" class="admin-btn" :disabled="creating" @click="closeCreate">取消</button>
          <button type="submit" class="admin-btn is-primary" :disabled="creating">
            {{ creating ? '创建中…' : '创建成员' }}
          </button>
        </footer>
      </form>
    </dialog>
  </main>
</template>
