import { createSlice } from '@reduxjs/toolkit';

// The one thing that has to survive a failed request: "that was refused because you are out of credits", shown as a banner until dismissed.
const creditsSlice = createSlice({
  name: 'credits',
  initialState: { notice: null },
  reducers: {
    showCreditsNotice: (state, action) => { state.notice = action.payload; },
    dismissCreditsNotice: (state) => { state.notice = null; },
  },
  // a notice belongs to one person in one workspace: it must not follow them to another
  extraReducers: (builder) => {
    builder
      .addMatcher((a) => ['auth/logout', 'workspace/setActiveOrganization', 'workspace/clearActiveOrganization'].includes(a.type), (state) => { state.notice = null; });
  },
});

export const { showCreditsNotice, dismissCreditsNotice } = creditsSlice.actions;
export default creditsSlice.reducer;
