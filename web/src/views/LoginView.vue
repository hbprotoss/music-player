<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ApiError } from '@/api/client'
import { authState, login, logout } from '@/stores/auth'

const route = useRoute()
const router = useRouter()

const username = ref('')
const password = ref('')
const remember = ref(false)
const loading = ref(false)
const error = ref('')

/** 仅接受站内绝对路径，避免开放重定向 */
function redirectTarget(): string | null {
  const raw = route.query.redirect
  if (typeof raw === 'string' && raw.startsWith('/') && !raw.startsWith('//')) return raw
  return null
}

async function onSubmit(): Promise<void> {
  if (loading.value) return
  error.value = ''
  loading.value = true
  try {
    await login(username.value, password.value, remember.value)
    if (authState.user?.role !== 'admin') {
      await logout().catch(() => {})
      error.value = '仅管理员账号可以登录管理后台'
      return
    }
    const target = redirectTarget()
    if (target) {
      await router.replace(target)
    } else {
      await router.replace({ name: 'admin-users' })
    }
  } catch (err) {
    if (err instanceof ApiError) {
      error.value = err.message
    } else {
      error.value = '无法连接服务器，请稍后重试'
    }
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="admin-auth-page">
    <div class="admin-auth-card">
      <div class="admin-auth-brand">
        <span class="admin-logo" aria-hidden="true">
          <svg viewBox="0 0 40 40"><use href="#logo-bars" /></svg>
        </span>
        <div class="admin-brand-text">
          <b>拾音管理后台</b>
          <small>SHIYIN ADMIN</small>
        </div>
      </div>

      <form class="admin-form" @submit.prevent="onSubmit">
        <h1 class="admin-form-title">管理员登录</h1>
        <p class="admin-form-desc">请使用管理员账号登录账号管理后台。</p>

        <label class="admin-field" for="login-username">
          <span class="admin-label">用户名</span>
          <input
            id="login-username"
            v-model="username"
            class="admin-input"
            name="username"
            type="text"
            autocomplete="username"
            autocapitalize="off"
            spellcheck="false"
            placeholder="请输入用户名"
            required
            :disabled="loading"
          />
        </label>

        <label class="admin-field" for="login-password">
          <span class="admin-label">密码</span>
          <input
            id="login-password"
            v-model="password"
            class="admin-input"
            name="password"
            type="password"
            autocomplete="current-password"
            placeholder="请输入密码"
            required
            :disabled="loading"
          />
        </label>

        <label class="admin-checkbox">
          <input v-model="remember" name="remember" type="checkbox" :disabled="loading" />
          <span>记住我</span>
        </label>

        <p v-if="error" class="admin-alert is-error" role="alert">{{ error }}</p>

        <button type="submit" class="admin-btn is-primary is-block" :disabled="loading">
          {{ loading ? '登录中…' : '登录' }}
        </button>
      </form>

      <p class="admin-auth-foot">SHIYIN · 账号管理后台</p>
    </div>
  </div>
</template>
