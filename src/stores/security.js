import { defineStore } from 'pinia';

export const useSecurityStore = defineStore('security', {
  state: () => ({
    hint: '',
    password: ''
  }),

  getters: {
    isEnabled: (state) => state.password && state.password.trim() !== '',
  },

  actions: {
    updateSecurity(security) {
      this.hint = security.hint || '';
      this.password = security.password || '';
      this.saveToLocalStorage();
    },

    loadFromLocalStorage() {
      try {
        const saved = localStorage.getItem('security-settings');
        if (saved) {
          const data = JSON.parse(saved);
          this.hint = data.hint || '';
          this.password = data.password || '';
        }
      } catch (error) {
        console.error('加载安全设置失败:', error);
      }
    },

    saveToLocalStorage() {
      try {
        localStorage.setItem('security-settings', JSON.stringify({
          hint: this.hint,
          password: this.password
        }));
      } catch (error) {
        console.error('保存安全设置失败:', error);
      }
    },

    verify(password) {
      return password === this.password;
    }
  }
});
