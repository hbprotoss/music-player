<script setup lang="ts">
import { computed, ref } from 'vue'
import { useDesktop } from '@/composables/useDesktop'
import { useRouter } from 'vue-router'
import { ApiError } from '@/api/client'
import type { ArtId } from '@/lib/art'
import { AVATAR_PRESETS, isAvatarId } from '@/lib/avatars'
import { useOverlay } from '@/composables/useOverlay'
import { authState, isAdmin, logout, updateProfile } from '@/stores/auth'
import { showToast, themePreference, setThemePreference, type ThemePreference } from '@/stores/ui'
import AppIcon from '@/components/AppIcon.vue'
import Cover from '@/components/Cover.vue'

defineOptions({ name: 'ProfileView' })

const router = useRouter()
const isDesktop = useDesktop()
const { close } = useOverlay('/')

const user = computed(() => authState.user)
const roleLabel = computed(() => (user.value?.role === 'admin' ? '管理员' : '成员'))

const initialAvatar = user.value?.avatar
const displayName = ref(user.value?.displayName ?? '')
const selectedAvatar = ref<ArtId>(isAvatarId(initialAvatar) ? initialAvatar : 'night')
const saving = ref(false)
const loggingOut = ref(false)
const error = ref('')

const themeOptions: { id: ThemePreference; label: string; hint: string; icon: string }[] = [
  { id: 'system', label: '跟随系统', hint: '随设备深浅色自动切换', icon: 'i-disc' },
  { id: 'light', label: '浅色', hint: '晨雾 · 明亮通透', icon: 'i-sun' },
  { id: 'dark', label: '深色', hint: '夜幕 · 沉浸暗调', icon: 'i-moon' },
]

function onPickTheme(pref: ThemePreference): void {
  setThemePreference(pref)
}

async function onSave(): Promise<void> {
  if (saving.value) return
  error.value = ''
  const name = displayName.value.trim()
  if (name.length < 1) {
    error.value = '显示名不能为空'
    return
  }
  if (name.length > 40) {
    error.value = '显示名不能超过 40 个字符'
    return
  }
  saving.value = true
  try {
    await updateProfile({ displayName: name, avatar: selectedAvatar.value })
    displayName.value = name
    showToast('已保存')
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : '无法连接服务器，请稍后重试'
  } finally {
    saving.value = false
  }
}

async function onLogout(): Promise<void> {
  if (loggingOut.value) return
  loggingOut.value = true
  error.value = ''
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
</script>

<template>
  <div class="screen auth-screen profile-screen" style="--a1: #FF7A45; --a2: #7C5CFC">
    <div class="ambient" aria-hidden="true"></div>

    <div class="content auth-content profile-content">
      <header class="profile-top">
        <button type="button" class="iconbtn round-40" aria-label="返回" @click="close">
          <AppIcon name="i-chev-left" :size="22" />
        </button>
        <h1 class="profile-title">账号资料</h1>
      </header>

      <section class="auth-card" aria-labelledby="profile-account">
        <div class="auth-head">
          <p class="eyebrow accent">ACCOUNT</p>
          <h2 id="profile-account">账号信息</h2>
        </div>
        <div class="profile-info">
          <div class="profile-row">
            <span class="profile-key">用户名</span>
            <span class="profile-val">{{ user?.username ?? '—' }}</span>
          </div>
          <div class="profile-row">
            <span class="profile-key">角色</span>
            <span class="profile-val">
              <span class="meta-tag" :class="{ 'is-accent': user?.role === 'admin' }">{{ roleLabel }}</span>
            </span>
          </div>
          <div class="profile-row">
            <span class="profile-key">Navidrome</span>
            <span class="profile-val">
              <span class="meta-tag" :class="{ 'is-accent': user?.hasNavidromeBinding }">
                {{ user?.hasNavidromeBinding ? '已绑定' : '未绑定' }}
              </span>
              <small v-if="user?.hasNavidromeBinding && user.navidromeUsername">{{ user.navidromeUsername }}</small>
            </span>
          </div>
        </div>
      </section>

      <section class="auth-card" aria-labelledby="profile-appearance">
        <div class="auth-head">
          <p class="eyebrow accent">APPEARANCE</p>
          <h2 id="profile-appearance">外观主题</h2>
        </div>
        <div class="theme-options" role="radiogroup" aria-label="外观主题">
          <button
            v-for="opt in themeOptions"
            :key="opt.id"
            type="button"
            class="theme-opt"
            :class="{ 'is-active': themePreference === opt.id }"
            role="radio"
            :aria-checked="themePreference === opt.id"
            @click="onPickTheme(opt.id)"
          >
            <span class="theme-opt-icon" aria-hidden="true">
              <AppIcon :name="opt.icon" :size="19" />
            </span>
            <strong>{{ opt.label }}</strong>
            <small>{{ opt.hint }}</small>
          </button>
        </div>
        <p class="form-hint">选择会保存在本机，下次打开自动应用。</p>
      </section>

      <RouterLink v-if="isAdmin && isDesktop" :to="{ name: 'admin-users' }" class="profile-admin-link">
        <span class="profile-admin-icon" aria-hidden="true">
          <AppIcon name="i-headphones" :size="18" />
        </span>
        <span class="profile-admin-text">
          <strong>账号管理控制台</strong>
          <small>创建成员、重置密码与绑定 Navidrome（PC 端专属）</small>
        </span>
        <AppIcon name="i-chev-right" :size="18" />
      </RouterLink>

      <p v-else-if="isAdmin" class="profile-admin-hint">
        <AppIcon name="i-headphones" :size="16" />
        <span>账号管理功能仅在电脑端开放，请在电脑浏览器中打开。</span>
      </p>

      <form class="auth-card" @submit.prevent="onSave">
        <div class="auth-head">
          <h2>个人资料</h2>
        </div>

        <div class="form-row">
          <label class="auth-field" for="profile-display-name">
            <span>显示名</span>
            <input
              id="profile-display-name"
              v-model="displayName"
              name="displayName"
              type="text"
              autocomplete="nickname"
              maxlength="40"
              placeholder="1–40 个字符"
              :disabled="saving"
            />
          </label>
          <p class="form-hint">1–40 个字符，将显示在首页问候语中。</p>
        </div>

        <div class="form-row">
          <span class="form-label">头像</span>
          <div class="avatar-grid" role="group" aria-label="选择头像">
            <button
              v-for="preset in AVATAR_PRESETS"
              :key="preset.id"
              type="button"
              class="avatar-opt"
              :class="{ 'is-active': selectedAvatar === preset.id }"
              :aria-label="`选择头像：${preset.label}`"
              :aria-pressed="selectedAvatar === preset.id"
              :disabled="saving"
              @click="selectedAvatar = preset.id"
            >
              <Cover :art="preset.id" fluid />
              <span v-if="selectedAvatar === preset.id" class="avatar-opt-check" aria-hidden="true">
                <AppIcon name="i-check" :size="11" />
              </span>
            </button>
          </div>
        </div>

        <p v-if="error" class="auth-error" role="alert">{{ error }}</p>

        <button type="submit" class="btn-primary auth-submit" :disabled="saving">
          {{ saving ? '保存中…' : '保存修改' }}
        </button>
      </form>

      <button type="button" class="btn-danger profile-logout" :disabled="loggingOut" @click="onLogout">
        {{ loggingOut ? '退出中…' : '退出登录' }}
      </button>
    </div>
  </div>
</template>
