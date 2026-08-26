import { Provider } from 'react-redux';
import { store } from '../store/store';
import AuthBootstrap from '../components/auth/AuthBootstrap';
import '../styles/globals.css';

export default function App({ Component, pageProps }) {
  return (
    <Provider store={store}>
      <AuthBootstrap>
        <Component {...pageProps} />
      </AuthBootstrap>
    </Provider>
  );
}
