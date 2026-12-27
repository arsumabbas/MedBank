import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {applyAppFont, getStoredAppFont} from './lib/appFont';
import {applyAppTheme, getStoredAppTheme} from './lib/appTheme';

applyAppFont(getStoredAppFont());
applyAppTheme(getStoredAppTheme());

createRoot(document.getElementById('root')!).render(<App />);
