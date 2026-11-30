import React, { useState } from 'react';
import Dashboard from './components/Dashboard';
import Login from './components/Login';

function App() {
  const [user, setUser] = useState(() => {
    try {
      const savedUser = localStorage.getItem('satpam_user');
      if (!savedUser) return null;
      const parsed = JSON.parse(savedUser);
      if (parsed && (parsed.google_id || parsed.email)) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  });

  const handleLoginSuccess = (userData) => {
    setUser(userData);
    try {
      localStorage.setItem('satpam_user', JSON.stringify(userData));
    } catch (e) {
      console.warn('Failed to save user session to localStorage:', e);
    }
  };

  const handleLogout = () => {
    setUser(null);
    try {
      localStorage.removeItem('satpam_user');
    } catch (e) {
      console.warn('Failed to clear user session from localStorage:', e);
    }
  };

  if (!user) {
    return <Login onLoginSuccess={handleLoginSuccess} />;
  }

  return <Dashboard user={user} onLogout={handleLogout} />;
}

export default App;
