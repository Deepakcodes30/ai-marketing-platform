import { configureStore } from '@reduxjs/toolkit';
import authReducer from './slices/authSlice';
import workspaceReducer from './slices/workspaceSlice';
import { baseApi } from './api/baseApi';
import creditsReducer from './slices/creditsSlice';
import adminReducer from './slices/adminSlice';
import { usageMiddleware } from './usageMiddleware';
import { creditsMiddleware } from './creditsMiddleware';
import { workspaceCacheGuard } from './workspaceCacheGuard';

export const store = configureStore({
  reducer: {
    auth: authReducer,
    workspace: workspaceReducer,
    credits: creditsReducer,
    admin: adminReducer,
    [baseApi.reducerPath]: baseApi.reducer,
  },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(workspaceCacheGuard, baseApi.middleware, usageMiddleware, creditsMiddleware),
});
