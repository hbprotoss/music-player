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
  <div class="screen auth-screen login-screen" style="--a1: #FF6B3D; --a2: #7C5CFC">
    <div class="ambient" aria-hidden="true"></div>

    <div class="content auth-content">
      <header class="auth-brand">
        <span class="logo-tile xl">
          <svg viewBox="0 0 40 40" aria-hidden="true"><use href="#logo-bars" /></svg>
        </span>
        <h1>拾音</h1>
        <p class="auth-en">S H I Y I N</p>
        <p class="auth-slogan">账号管理控制台</p>
      </header>

      <form class="auth-card" @submit.prevent="onSubmit">
        <div class="auth-head">
          <p class="eyebrow accent">ADMIN CONSOLE</p>
          <h2>管理员登录</h2>
          <p class="auth-sub">使用拾音管理员账号登录账号管理后台。</p>
        </div>

        <label class="auth-field">
          <span>用户名</span>
          <input
            v-model="username"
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

        <label class="auth-field">
          <span>密码</span>
          <input
            v-model="password"
            name="password"
            type="password"
            autocomplete="current-password"
            placeholder="请输入密码"
            required
            :disabled="loading"
          />
        </label>

        <label class="auth-remember">
          <input v-model="remember" name="remember" type="checkbox" :disabled="loading" />
          <span>记住我</span>
        </label>

        <p v-if="error" class="auth-error" role="alert">{{ error }}</p>

        <button type="submit" class="btn-primary auth-submit" :disabled="loading">
          {{ loading ? '登录中…' : '登录' }}
        </button>
      </form>

      <p class="auth-foot">SHIYIN · 账号管理后台</p>
    </div>
  </div>
</template>
