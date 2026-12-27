import React, { createContext, useState, useContext, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { jwtDecode } from 'jwt-decode';
import { API_KEYCLOAK_ADAPTER_URL, REACT_APP_API_URL } from '../config';
import { Platform } from 'react-native';


interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  expiresIn: number | null;
  roles: string[];
  userName: string | null;
  userId: string | null;
  firstLogin: boolean;
  permissions: string[];
  storeId: number | null;
  storeIds: number[];
  appUserRole: string | null;
  loading: boolean;
  error: string | null;
}


interface AuthContextType extends AuthState {
  login: (username: string, password: string, signal?: AbortSignal) => Promise<boolean>;
  logout: () => Promise<void>;
  setFirstLoginFalse: () => Promise<void>;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

const Storage = {
  async setItem(key: string, value: string): Promise<void> {
    try {
      if (Platform.OS === 'web') {
        sessionStorage.setItem(key, value);
      }
      await AsyncStorage.setItem(key, value);
    } catch (error) {
      console.error('Error guardando datos:', error);
    }
  },

  async getItem(key: string): Promise<string | null> {
    try {
      if (Platform.OS === 'web') {
        return sessionStorage.getItem(key);
      }
      return await AsyncStorage.getItem(key);
    } catch (error) {
      console.error('Error obteniendo datos:', error);
      return null;
    }
  },

  async removeItem(key: string): Promise<void> {
    try {
      if (Platform.OS === 'web') {
        sessionStorage.removeItem(key);
      }
      await AsyncStorage.removeItem(key);
    } catch (error) {
      console.error('Error eliminando datos:', error);
    }
  },

  async multiSet(keyValuePairs: [string, string][]): Promise<void> {
    try {
      if (Platform.OS === 'web') {
        keyValuePairs.forEach(([key, value]) => {
          sessionStorage.setItem(key, value);
        });
        return;
      }
      await AsyncStorage.multiSet(keyValuePairs);
    } catch (error) {
      console.error('Error guardando múltiples datos:', error);
    }
  },

  async multiGet(keys: string[]): Promise<readonly [string, string | null][]> {
    try {
      if (Platform.OS === 'web') {
        return keys.map(key => [key, sessionStorage.getItem(key)] as [string, string | null]);
      }
      return await AsyncStorage.multiGet(keys);
    } catch (error) {
      console.error('Error obteniendo múltiples datos:', error);
      return keys.map(key => [key, null] as [string, string | null]);
    }
  },

  async multiRemove(keys: string[]): Promise<void> {
    try {
      if (Platform.OS === 'web') {
        keys.forEach(key => sessionStorage.removeItem(key));
        return;
      }
      await AsyncStorage.multiRemove(keys);
    } catch (error) {
      console.error('Error eliminando múltiples datos:', error);
    }
  }
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authState, setAuthState] = useState<AuthState>({
    accessToken: null,
    refreshToken: null,
    expiresIn: null,
    roles: [],
    userName: null,
    userId: null,
    firstLogin: false,
    permissions: [],
    storeId: null,
    storeIds: [],
    appUserRole: null,
    loading: true,
    error: null,
  });

  const setAxiosAuthHeader = (token: string | null) => {
    if (token) {
      axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
    } else {
      delete axios.defaults.headers.common['Authorization'];
    }
  };

  const isTokenExpiringSoon = (token: string): boolean => {
    try {
      const decoded = jwtDecode<any>(token);
      const currentTime = Date.now() / 1000;
      return decoded.exp - currentTime < 300;
    } catch {
      return true;
    }
  };

  const refreshAccessToken = async (tokenToUse?: string) => {
    try {
      let refreshToken = tokenToUse || authState.refreshToken;

      if (!refreshToken) {
        const storedRefreshToken = await Storage.getItem('refreshToken');
        if (!storedRefreshToken) {
          throw new Error("No refresh token available");
        }
        refreshToken = storedRefreshToken;
      }
      const response = await axios.post(
        `${API_KEYCLOAK_ADAPTER_URL}/token`,
        new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
          client_id: 'proyecto-h-client',
        }),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
      );

      const { access_token, refresh_token, expires_in } = response.data;
      const decodedToken = jwtDecode<any>(access_token);
      const userRoles = decodedToken.realm_access?.roles || [];
      const isAdmin = userRoles.includes('admin');
      const userName = decodedToken.preferred_username;
      const userId = decodedToken.sub;

      await Storage.multiSet([
        ['accessToken', access_token],
        ['refreshToken', refresh_token],
        ['expiresIn', expires_in.toString()],
        ['userName', userName],
        ['userId', userId],
        ['roles', JSON.stringify(isAdmin ? ['admin'] : ['user'])],
      ]);

      setAxiosAuthHeader(access_token);
      setAuthState(prev => ({
        ...prev,
        accessToken: access_token,
        refreshToken: refresh_token,
        expiresIn: expires_in,
        roles: isAdmin ? ['admin'] : ['user'],
        userName,
        userId,
        loading: false,
        error: null
      }));

      return response.data;
    } catch (error: any) {
      if (error.response?.status === 401 || error.response?.status === 403) {
        await logout();
      }
      throw error;
    }
  };

  const login = async (username: string, password: string, signal?: AbortSignal): Promise<boolean> => {
    try {
      const response = await axios.post(
        `${API_KEYCLOAK_ADAPTER_URL}/token`,
        new URLSearchParams({
          grant_type: 'password',
          username,
          password,
          client_id: 'proyecto-h-client',
        }),
        {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          withCredentials: false,
          timeout: 90000,
          signal,
        }
      );

      const { access_token, refresh_token, expires_in } = response.data;
      const decodedToken = jwtDecode<any>(access_token);

      console.log('Decoded token:', decodedToken);
      console.log('Roles from token:', decodedToken.realm_access?.roles);

      const userRoles = decodedToken.realm_access?.roles || [];
      const isAdmin = userRoles.includes('admin');
      const userName = decodedToken.preferred_username;
      const userId = decodedToken.sub;

      // ── Verificar cuenta + leer firstLogin ──────────────────────────────────
      // Reglas:
      //   admin (role=admin) → 404 en DB es normal, firstLogin=false, continuar
      //   user  (role=user)  → DEBE estar en DB; 404 → bloqueado (fail-closed)
      //   cualquiera         → 403 ACCOUNT_SUSPENDED → bloqueado
      //   user               → 5xx / error de red → bloqueado
      let firstLogin = false;
      let permissions: string[] = [];
      let storeId: number | null = null;
      let storeIds: number[] = [];
      let appUserRole: string | null = null;
      if (!isAdmin) {
        try {
          const profileResp = await axios.get(
            `${REACT_APP_API_URL}/api/v2/users/by-username/${encodeURIComponent(userName.toLowerCase())}`,
            { timeout: 90000, signal }
          );
          firstLogin   = profileResp.data?.firstLogin   ?? false;
          permissions  = profileResp.data?.permissions  ?? [];
          storeId      = profileResp.data?.storeId      ?? null;
          storeIds     = profileResp.data?.storeIds     ?? [];
          appUserRole  = profileResp.data?.role         ?? null;
        } catch (profileErr: any) {
          const profileStatus: number = profileErr.response?.status ?? 0;
          if (profileStatus === 403 &&
              profileErr.response?.data?.error === 'ACCOUNT_SUSPENDED') {
            const err: any = new Error('ACCOUNT_SUSPENDED');
            err.suspended = true;
            throw err;
          }
          // 404 → usuario no registrado en el sistema → bloquear
          // 5xx / timeout → no se puede verificar → bloquear
          const err: any = new Error('ACCESS_DENIED');
          err.suspended = true;
          throw err;
        }
      } else {
        // Para admins en Keycloak: obtener su rol de negocio (ADMIN/SOCIO/CONTADOR)
        // 404 → no tiene perfil en DB (ej: admin principal) → queda null = acceso total
        try {
          const profileResp = await axios.get(
            `${REACT_APP_API_URL}/api/v2/users/by-username/${encodeURIComponent(userName.toLowerCase())}`,
            { timeout: 15000, signal }
          );
          appUserRole = profileResp.data?.role         ?? null;
          permissions = profileResp.data?.permissions ?? [];
        } catch {
          // Sin perfil en DB o error de red → acceso total (comportamiento anterior)
        }
      }

      await Storage.multiSet([
        ['accessToken', access_token],
        ['refreshToken', refresh_token],
        ['expiresIn', expires_in.toString()],
        ['userName', userName],
        ['userId', userId],
        ['roles', JSON.stringify(isAdmin ? ['admin'] : ['user'])],
        ['firstLogin', String(firstLogin)],
        ['permissions', JSON.stringify(permissions)],
        ['storeId', storeId !== null ? String(storeId) : ''],
        ['storeIds', JSON.stringify(storeIds)],
        ['appUserRole', appUserRole ?? ''],
      ]);

      setAxiosAuthHeader(access_token);
      setAuthState({
        accessToken: access_token,
        refreshToken: refresh_token,
        expiresIn: expires_in,
        roles: isAdmin ? ['admin'] : ['user'],
        userName,
        userId,
        firstLogin,
        permissions,
        storeId,
        storeIds,
        appUserRole,
        loading: false,
        error: null,
      });

      return true;
    } catch (error: any) {
      console.error('Login error:', error);
      setAuthState(prev => ({ ...prev, loading: false, error: null }));
      // Re-throw para mensajes específicos ya marcados
      if (error.suspended || error.serverError) throw error;
      // Solicitud cancelada (usuario reintentó) → silencioso
      if (axios.isCancel(error)) return false;
      // Timeout o error de red → servidor no respondió
      if (error.code === 'ECONNABORTED' || error.code === 'ERR_NETWORK') {
        const err: any = new Error('TIMEOUT');
        err.serverError = true;
        throw err;
      }
      // Keycloak bloquea login de cuenta deshabilitada con "Account disabled"
      const errorDesc: string = error?.response?.data?.error_description ?? '';
      if (errorDesc.toLowerCase().includes('account disabled')) {
        const err: any = new Error('ACCOUNT_SUSPENDED');
        err.suspended = true;
        throw err;
      }
      // Otros errores (credenciales incorrectas, etc.) → retorna false
      return false;
    }
  };

  const logout = async () => {
    try {
      await Storage.multiRemove([
        'accessToken',
        'refreshToken',
        'expiresIn',
        'userName',
        'userId',
        'roles',
        'firstLogin',
        'permissions',
        'storeId',
        'storeIds',
        'appUserRole',
      ]);

      setAxiosAuthHeader(null);
      setAuthState({
        accessToken: null,
        refreshToken: null,
        expiresIn: null,
        roles: [],
        userName: null,
        userId: null,
        firstLogin: false,
        permissions: [],
        storeId: null,
        storeIds: [],
        appUserRole: null,
        loading: false,
        error: null,
      });
    } catch (error) {
      console.error('Logout error:', error);
    }
  };

  const setFirstLoginFalse = async () => {
    await Storage.setItem('firstLogin', 'false');
    setAuthState(prev => ({ ...prev, firstLogin: false }));
  };

  useEffect(() => {
    const initializeAuth = async () => {
      try {
        const storageData = await Storage.multiGet([
          'accessToken',
          'refreshToken',
          'expiresIn',
          'userName',
          'userId',
          'roles',
          'firstLogin',
          'permissions',
          'storeId',
          'storeIds',
          'appUserRole',
        ]);

        const storageMap = Object.fromEntries(storageData);
        const accessToken = storageMap.accessToken;
        const refreshToken = storageMap.refreshToken;

        if (accessToken && refreshToken) {
          try {
            if (isTokenExpiringSoon(accessToken)) {
              await refreshAccessToken();
            } else {
              setAxiosAuthHeader(accessToken);

              let roles: string[] = [];
              try {
                if (storageMap.roles) {
                  roles = JSON.parse(storageMap.roles);
                }
              } catch (e) {
              }

              setAuthState({
                accessToken,
                refreshToken,
                expiresIn: parseInt(storageMap.expiresIn || '0', 10),
                roles,
                userName: storageMap.userName,
                userId: storageMap.userId,
                firstLogin: storageMap.firstLogin === 'true',
                permissions: storageMap.permissions ? JSON.parse(storageMap.permissions) : [],
                storeId: storageMap.storeId ? Number(storageMap.storeId) : null,
                storeIds: storageMap.storeIds ? JSON.parse(storageMap.storeIds) : [],
                appUserRole: storageMap.appUserRole || null,
                loading: false,
                error: null,
              });
            }
          } catch (tokenError) {
            setAuthState(prev => ({
              ...prev,
              accessToken: null,
              refreshToken: null,
              roles: [],
              permissions: [],
              storeId: null,
              storeIds: [],
              loading: false,
              error: null
            }));
          }
        } else {
          setAuthState(prev => ({ ...prev, loading: false }));
        }
      } catch (error) {
        console.error('Error initializing auth:', error);
        setAuthState(prev => ({ ...prev, loading: false }));
      }
    };

    initializeAuth();
  }, []);

  useEffect(() => {
    const interceptor = axios.interceptors.response.use(
      response => response,
      async error => {
        const originalRequest = error.config;
        if (
          error.response?.status === 401 &&
          !originalRequest._retry &&
          authState.refreshToken
        ) {
          originalRequest._retry = true;
          try {
            const newTokens = await refreshAccessToken();
            originalRequest.headers['Authorization'] = `Bearer ${newTokens.access_token}`;
            return axios(originalRequest);
          } catch (refreshError) {
            await logout();
            return Promise.reject(error);
          }
        }
        return Promise.reject(error);
      }
    );

    return () => {
      axios.interceptors.response.eject(interceptor);
    };
  }, [authState.refreshToken]);

  if (authState.loading) {
    return null;
  }

  return (
    <AuthContext.Provider
      value={{
        ...authState,
        login,
        logout,
        setFirstLoginFalse,
        isAuthenticated: !!authState.accessToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth debe ser usado dentro de un AuthProvider');
  }
  return context;
};
