import 'bulma/css/bulma.min.css'
import './styles/theme.css'
import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import { installAuthInterceptor } from './stores/auth'

const app = createApp(App)
app.use(createPinia())
installAuthInterceptor()
app.use(router).mount('#app')
