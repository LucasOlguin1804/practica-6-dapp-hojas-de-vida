import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './estilos.css'
import App from './App.jsx'
import { AppProvider } from './AppContext.jsx'

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <AppProvider>
      <App />
    </AppProvider>
  </BrowserRouter>,
)
