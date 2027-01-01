import { createSlice } from '@reduxjs/toolkit';

// The Admin panel's session token. Like the access token it lives only in memory, so reloading the page asks for the password (and code) again.
const adminSlice = createSlice({
  name: 'admin',
  initialState: { token: null },
  reducers: {
    setAdminSession: (state, action) => { state.token = action.payload.token; },
    clearAdminSession: (state) => { state.token = null; },
  },
  extraReducers: (builder) => {
    // signing out of the app, or signing in as someone, always ends it
    builder.addCase('auth/logout', (state) => { state.token = null; });
  },
});

export const { setAdminSession, clearAdminSession } = adminSlice.actions;
export default adminSlice.reducer;
