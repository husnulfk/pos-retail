import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type UserRole = 'CASHIER' | 'SUPERVISOR' | 'ADMIN'

export interface AuthUser {
  id: number
  username: string
  full_name: string
  role: UserRole
  is_active?: boolean
}

interface AuthState {
  token: string | null
  user: AuthUser | null
  setSession: (token: string, user: AuthUser) => void
  clearSession: () => void
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      setSession: (token, user) => set({ token, user }),
      clearSession: () => set({ token: null, user: null }),
    }),
    {
      name: 'pos-retail-auth',
    },
  ),
)
