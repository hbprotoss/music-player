<script setup lang="ts">
import { computed, onMounted, reactive, watch } from 'vue'
import { bindNavidrome, unbindNavidrome, type ApiUser } from '@/api/auth'
import { ensureUsers, errorMessage, loadUsers, replaceUser, usersState } from '@/stores/users'
import { showToast } from '@/stores/ui'
import AppIcon from '@/components/AppIcon.vue'

defineOptions({ name: 'AdminNavidromeView' })

const users = computed(() => usersState.users)
const loading = computed(() => usersState.loading)
const loadError = computed(() => usersState.error)

interface RowState {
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
        ndUsername: user.navidromeUsername ?? '',
        ndApiKey: '',
      }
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
    const row = rows[user.id]
    if (row) {
      row.ndApiKey = ''
      row.ndUsername = ''
    }
    replaceUser(updated)
    showToast('已解除 Navidrome 绑定')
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
        为每位成员绑定其 Navidrome 用户名与 API key；绑定后会校验凭据，成员使用客户端前需完成绑定。
      </p>
      <button type="button" class="admin-btn" :disabled="loading" @click="loadUsers">
        <AppIcon name="i-sort" :size="14" />
        {{ loading ? '刷新中…' : '刷新列表' }}
      </button>
    </div>

    <div class="admin-panel admin-tips admin-tips-wide">
      <div class="admin-panel-head">
        <h2>操作说明</h2>
      </div>
      <div class="admin-panel-body">
        <ul>
          <li>每位成员都需要先在 Navidrome 后台建号，再回到这里绑定。</li>
          <li>API key 以 <code>nds_</code> 开头，仅用于本次校验，不会保存在浏览器中。</li>
          <li>重新绑定会覆盖该成员原有的 Navidrome 用户名与 API key。</li>
        </ul>
      </div>
    </div>

    <section class="admin-panel admin-list-panel admin-navidrome-panel" aria-labelledby="navidrome-list-title">
      <div class="admin-panel-head admin-list-head">
        <div>
          <h2 id="navidrome-list-title">成员绑定列表</h2>
          <p>共 {{ users.length }} 位成员，{{ users.filter((u) => u.hasNavidromeBinding).length }} 位已绑定</p>
        </div>
      </div>

      <div class="admin-panel-body">
        <p v-if="loadError" class="admin-alert is-error" role="alert">{{ loadError }}</p>

        <p v-if="loading && users.length === 0" class="admin-empty">正在加载成员…</p>
        <p v-else-if="!loading && !loadError && users.length === 0" class="admin-empty">
          暂无成员，请先在「家人账号」中创建。
        </p>

        <div v-else class="admin-table-wrap">
          <table class="admin-table admin-table-bind">
            <thead>
              <tr>
                <th>用户</th>
                <th>绑定状态</th>
                <th>Navidrome 用户名</th>
                <th>API key</th>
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
                    <span class="admin-tag" :class="{ 'is-accent': user.hasNavidromeBinding }">
                      {{ user.hasNavidromeBinding ? '已绑定' : '未绑定' }}
                    </span>
                  </td>
                  <td>
                    <input
                      :id="`admin-nd-user-${user.id}`"
                      v-model="rows[user.id].ndUsername"
                      class="admin-input is-sm"
                      type="text"
                      autocomplete="off"
                      autocapitalize="off"
                      spellcheck="false"
                      placeholder="Navidrome 登录用户名"
                      :aria-label="`${user.displayName || user.username} 的 Navidrome 用户名`"
                      :disabled="isBusy(`${user.id}:bind`)"
                    />
                  </td>
                  <td>
                    <input
                      :id="`admin-nd-key-${user.id}`"
                      v-model="rows[user.id].ndApiKey"
                      class="admin-input is-sm"
                      type="password"
                      autocomplete="off"
                      autocapitalize="off"
                      spellcheck="false"
                      placeholder="nds_ 开头的 API key"
                      :aria-label="`${user.displayName || user.username} 的 Navidrome API key`"
                      :disabled="isBusy(`${user.id}:bind`)"
                    />
                  </td>
                  <td>
                    <div class="admin-row-actions">
                      <button
                        type="button"
                        class="admin-btn is-sm is-primary"
                        :disabled="isBusy(`${user.id}:bind`)"
                        @click="onBind(user)"
                      >
                        {{ isBusy(`${user.id}:bind`) ? '绑定中…' : user.hasNavidromeBinding ? '重新绑定' : '绑定' }}
                      </button>
                      <button
                        v-if="user.hasNavidromeBinding"
                        type="button"
                        class="admin-btn is-sm is-danger"
                        :disabled="isBusy(`${user.id}:unbind`)"
                        @click="onUnbind(user)"
                      >
                        {{ isBusy(`${user.id}:unbind`) ? '解绑中…' : '解绑' }}
                      </button>
                    </div>
                  </td>
                </tr>

                <tr v-if="rowErrors[user.id]" class="admin-tr-error">
                  <td colspan="5">
                    <p class="admin-alert is-error" role="alert">{{ rowErrors[user.id] }}</p>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  </main>
</template>
