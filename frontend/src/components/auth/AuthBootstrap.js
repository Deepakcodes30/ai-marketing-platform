import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { setCredentials, setAuthStatus } from '../../store/slices/authSlice';
import { endSession } from '../../store/api/baseApi';
import { useRefreshTokenMutation } from '../../store/api/authApi';
import Spinner from '../common/Spinner';

export default function AuthBootstrap({ children }) {
  const dispatch = useDispatch();
  const status = useSelector((state) => state.auth.status);
  const [refreshToken] = useRefreshTokenMutation();

  useEffect(() => {
    let isMounted = true;
    dispatch(setAuthStatus('loading'));

    refreshToken()
      .unwrap()
      .then((data) => {
        if (isMounted) dispatch(setCredentials(data));
      })
      .catch(() => {
        // No valid session: also drop the remembered workspace left behind by whoever used this browser last.
        if (isMounted) endSession(dispatch);
      });

    return () => {
      isMounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (status === 'idle' || status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  return children;
}
