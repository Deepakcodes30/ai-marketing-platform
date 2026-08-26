import { createSlice } from '@reduxjs/toolkit';

// accessToken lives only in memory (Redux state), never in localStorage.
// The refresh token is an httpOnly cookie the browser sends automatically,
// which is what lets a session survive a page reload (see AuthBootstrap).
const initialState = {
  user: null,
  accessToken: null,
  status: 'idle', // 'idle' | 'loading' | 'authenticated' | 'unauthenticated'
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    setCredentials: (state, action) => {
      if (action.payload.user) state.user = action.payload.user;
      state.accessToken = action.payload.accessToken;
      state.status = 'authenticated';
    },
    logout: (state) => {
      state.user = null;
      state.accessToken = null;
      state.status = 'unauthenticated';
    },
    setAuthStatus: (state, action) => {
      state.status = action.payload;
    },
  },
});

export const { setCredentials, logout, setAuthStatus } = authSlice.actions;
export default authSlice.reducer;
