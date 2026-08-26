import { createSlice } from '@reduxjs/toolkit';

const STORAGE_KEY = 'activeOrganizationId';

const getStoredActiveOrganizationId = () => {
  if (typeof window === 'undefined') return null; // guard against Next.js server render
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return stored ? Number(stored) : null;
};

const initialState = {
  activeOrganizationId: getStoredActiveOrganizationId(),
};

const workspaceSlice = createSlice({
  name: 'workspace',
  initialState,
  reducers: {
    setActiveOrganization: (state, action) => {
      state.activeOrganizationId = action.payload;
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(STORAGE_KEY, String(action.payload));
      }
    },
    clearActiveOrganization: (state) => {
      state.activeOrganizationId = null;
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(STORAGE_KEY);
      }
    },
  },
});

export const { setActiveOrganization, clearActiveOrganization } = workspaceSlice.actions;
export default workspaceSlice.reducer;
