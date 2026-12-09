<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { ApiError } from '../api/client'
import { useAuthStore } from '../stores/auth'

const auth = useAuthStore()
const router = useRouter()
const password = ref('')
const loading = ref(false)
const error = ref('')

async function submit() {
  if (!password.value || loading.value) return
  loading.value = true
  error.value = ''
  try {
    await auth.login(password.value)
    await router.replace('/monitor')
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '登录失败'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="login-wrap">
    <form class="login-card" @submit.prevent="submit">
      <div class="login-head">
        <p class="title is-4 has-text-white mb-1">NPPS4 管理后台</p>
        <p class="is-size-7">DAU &amp; 在线监测 · 请输入管理员密码</p>
      </div>
      <div class="login-body">
        <div class="field">
          <label class="label" for="pw">管理员密码</label>
          <div class="control">
            <input id="pw" v-model="password" class="input" :class="{ 'is-danger': error }" type="password" autocomplete="current-password" autofocus placeholder="••••••••" />
          </div>
        </div>
        <p v-if="error" class="help is-danger mb-3" role="alert">{{ error }}</p>
        <button class="button is-primary is-fullwidth has-text-weight-bold" :class="{ 'is-loading': loading }" :disabled="!password || loading" type="submit">登录</button>
      </div>
    </form>
  </div>
</template>
