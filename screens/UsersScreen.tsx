import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  ActivityIndicator, Modal, useWindowDimensions,
} from 'react-native';
import { Button, TextInput, Snackbar, IconButton } from 'react-native-paper';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import axios from 'axios';
import { REACT_APP_API_URL } from '../config';
import ConfirmDialog from '../components/ConfirmDialog';
import { COLOR, SPACE, RADIUS, FONT_SIZE, FONT_WEIGHT, SHADOW, BREAKPOINT } from '../theme';

// ─── Tipos ────────────────────────────────────────────────────────────────────

interface Store { id: number; name: string; active: boolean; }

interface AppUser {
  id: number;
  fullName: string;
  username: string;
  role: string;
  status: string;
  storeId: number | null;
  storeName: string | null;
  storeIds: number[];
  permissions: string[];
  createdAt: string;
}

type ProfileType = 'CAJERO' | 'ENCARGADO' | 'INVERSOR' | 'SOCIO' | 'CONTADOR' | 'ABOGADO';

interface UserForm {
  profileType: ProfileType;
  fullName: string;
  username: string;
  password: string;
  email: string;
  storeId: string;
  selectedStoreIds: number[];
}

const EMPTY_FORM: UserForm = {
  profileType: 'CAJERO',
  fullName: '', username: '', password: '', email: '',
  storeId: '', selectedStoreIds: [],
};

const PROFILE_OPTIONS: { value: ProfileType; label: string; icon: string; desc: string }[] = [
  { value: 'CAJERO',     label: 'Cajero',     icon: 'cash-register',    desc: 'Opera la caja de un local. Abre/cierra turnos y registra ventas. Acceso exclusivo al Punto de Venta.' },
  { value: 'ENCARGADO',  label: 'Encargado',  icon: 'account-hard-hat', desc: 'Supervisor de local. Acceso completo: POS, inventario, historial de ventas y operaciones.' },
  { value: 'SOCIO',      label: 'Socio',      icon: 'handshake',        desc: 'Admin de local. Acceso completo a su local: dashboard, turnos, operaciones, inventario y transacciones.' },
  { value: 'CONTADOR',   label: 'Contador',   icon: 'calculator',       desc: 'Acceso completo al sistema como el Socio: dashboard, turnos, operaciones, inventario y transacciones. No puede gestionar usuarios ni locales.' },
];

const DEFAULT_PERMISSIONS: Record<ProfileType, string[]> = {
  CAJERO:    ['POS'],
  ENCARGADO: ['POS', 'INVENTORY_READ', 'INVENTORY_WRITE', 'SALES_HISTORY', 'DASHBOARD', 'TRANSACTIONS'],
  INVERSOR:  ['DASHBOARD', 'SALES_HISTORY'],
  SOCIO:     ['DASHBOARD', 'SALES_HISTORY', 'INVENTORY_READ'],
  CONTADOR:  ['TRANSACTIONS', 'SALARY_PAYMENTS', 'SUPPLIER_PAYMENTS', 'SALES_HISTORY'],
  ABOGADO:   ['TRANSACTIONS'],
};

const ROLE_LABEL: Record<string, string> = {
  CAJERO: 'Cajero', ENCARGADO: 'Encargado', INVERSOR: 'Inversor', SOCIO: 'Socio',
  CONTADOR: 'Contador', ABOGADO: 'Abogado', ADMIN: 'Admin',
};
const ROLE_COLOR: Record<string, string> = {
  CAJERO:    '#D97706',
  ENCARGADO: '#2563EB', INVERSOR: '#7C3AED', SOCIO: '#0891B2',
  CONTADOR:  '#065F46', ABOGADO:  '#92400E', ADMIN: '#1F2937',
};

const statusLabel = (s: string) => s === 'ACTIVE' ? 'Activo' : 'Suspendido';
const statusColor = (s: string) => s === 'ACTIVE' ? '#168542' : '#d32121';

const ALL_PERMISSIONS: { key: string; label: string; desc: string; icon: string }[] = [
  { key: 'POS',               label: 'Punto de venta',              desc: 'Abrir y cerrar turnos, registrar ventas',              icon: 'cash-register' },
  { key: 'INVENTORY_READ',    label: 'Ver inventario (solo lectura)',desc: 'Consultar stock y movimientos, sin poder modificarlos', icon: 'package-variant-closed' },
  { key: 'INVENTORY_WRITE',   label: 'Modificar inventario',        desc: 'Ajustar stock, ingresar y editar productos',           icon: 'package-variant-remove' },
  { key: 'SALES_HISTORY',     label: 'Historial de ventas',         desc: 'Consultar turnos y ventas pasadas de los locales',     icon: 'receipt-text-outline' },
  { key: 'DASHBOARD',         label: 'Dashboard y estadísticas',    desc: 'Ver resumen de ingresos, egresos y balance general',   icon: 'view-dashboard-outline' },
  { key: 'TRANSACTIONS',      label: 'Transacciones y depósitos',   desc: 'Gestionar operaciones, depósitos bancarios y gastos',  icon: 'bank-transfer' },
  { key: 'SALARY_PAYMENTS',   label: 'Pagos de salarios',           desc: 'Registrar y consultar pagos a empleados',             icon: 'account-cash-outline' },
  { key: 'SUPPLIER_PAYMENTS', label: 'Pagos a proveedores',         desc: 'Registrar y consultar pagos a proveedores',           icon: 'truck-delivery-outline' },
  { key: 'CATALOG',           label: 'Catálogo de productos',       desc: 'Gestionar productos y categorías del menú',           icon: 'food-outline' },
];

// Nombre corto de cada permiso para mostrar en las cards de perfil
const PERM_SHORT: Record<string, string> = {
  POS:               'POS',
  INVENTORY_READ:    'Ver inventario',
  INVENTORY_WRITE:   'Modificar inventario',
  INVENTORY:         'Inventario',
  SALES_HISTORY:     'Historial',
  DASHBOARD:         'Dashboard',
  TRANSACTIONS:      'Transacciones',
  SALARY_PAYMENTS:   'Salarios',
  SUPPLIER_PAYMENTS: 'Proveedores',
  CATALOG:           'Catálogo',
};

const profileAccessLabel = (type: ProfileType): string => {
  const perms = DEFAULT_PERMISSIONS[type];
  if (perms.length === 0) return 'POS · Inventario · Historial · Operaciones';
  return perms.map(p => PERM_SHORT[p] ?? p).join(' · ');
};

// ─── UsersScreen ──────────────────────────────────────────────────────────────

export default function UsersScreen() {
  const API = REACT_APP_API_URL;
  const { width } = useWindowDimensions();
  const isDesktop = width >= BREAKPOINT.desktop;

  const [users, setUsers]           = useState<AppUser[]>([]);
  const [stores, setStores]         = useState<Store[]>([]);
  const [loading, setLoading]       = useState(false);
  const [snackbar, setSnackbar]     = useState('');

  // Modal crear usuario
  const [createModal, setCreateModal] = useState(false);
  const [form, setForm]               = useState<UserForm>(EMPTY_FORM);
  const [saving, setSaving]           = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [createModalError, setCreateModalError] = useState('');
  const [createFieldErrors, setCreateFieldErrors] = useState<{fullName?:boolean; username?:boolean; password?:boolean; storeId?:boolean; email?:boolean}>({});

  // Modal reasignar local
  const [reassignModal, setReassignModal]     = useState<AppUser | null>(null);
  const [reassignStoreId, setReassignStoreId] = useState('');
  const [reassigning, setReassigning]         = useState(false);
  const [reassignError, setReassignError]     = useState('');
  const [reassignStoreError, setReassignStoreError] = useState(false);

  // Modal reset password
  const [resetModal, setResetModal]     = useState<AppUser | null>(null);
  const [newPassword, setNewPassword]   = useState('');
  const [resetting, setResetting]       = useState(false);
  const [showNewPwd, setShowNewPwd]     = useState(false);
  const [resetError, setResetError]     = useState('');
  const [resetPwdError, setResetPwdError] = useState(false);

  // Modal permisos
  const [permissionsModal, setPermissionsModal] = useState<AppUser | null>(null);
  const [editPerms, setEditPerms]               = useState<string[]>([]);
  const [savingPerms, setSavingPerms]           = useState(false);
  const [permsError, setPermsError]             = useState('');

  // Modal acceso a locales
  const [storeAccessModal, setStoreAccessModal]     = useState<AppUser | null>(null);
  const [editStoreIds, setEditStoreIds]             = useState<number[]>([]);
  const [savingStoreAccess, setSavingStoreAccess]   = useState(false);
  const [storeAccessError, setStoreAccessError]     = useState('');

  // ConfirmDialog
  const [confirmDlg, setConfirmDlg] = useState<{ title: string; message: string; onConfirm: () => void } | null>(null);
  const askConfirm = (title: string, message: string, onConfirm: () => void) =>
    setConfirmDlg({ title, message, onConfirm });

  // ── Cargar datos ───────────────────────────────────────────────────────────

  const loadAll = useCallback(async () => {
    setLoading(true);
    // Carga independiente: si usuarios falla, locales igual se cargan para el formulario
    const [usersRes, storesRes] = await Promise.allSettled([
      axios.get<AppUser[]>(`${API}/api/v2/users`),
      axios.get<Store[]>(`${API}/api/v2/stores/active`),
    ]);
    if (usersRes.status === 'fulfilled')  setUsers(usersRes.value.data);
    else setSnackbar('Error al cargar usuarios');
    if (storesRes.status === 'fulfilled') setStores(storesRes.value.data);
    else setSnackbar('Error al cargar locales');
    setLoading(false);
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  // ── Crear usuario ──────────────────────────────────────────────────────────

  const isExternal = (p: ProfileType) => p !== 'CAJERO' && p !== 'ENCARGADO';

  const handleCreate = async () => {
    const errs: {fullName?:boolean; username?:boolean; password?:boolean; storeId?:boolean; email?:boolean} = {};
    if (!form.fullName.trim())  errs.fullName = true;
    if (!form.username.trim())  errs.username = true;
    if (!form.password)         errs.password = true;
    if (!isExternal(form.profileType) && !form.storeId) errs.storeId = true;
    if (isExternal(form.profileType) && !form.email.trim()) errs.email = true;
    if (Object.keys(errs).length > 0) {
      setCreateFieldErrors(errs);
      const missing = [
        errs.fullName  && 'nombre completo',
        errs.username  && 'username',
        errs.password  && 'contraseña',
        errs.storeId   && 'local',
        errs.email     && 'email',
      ].filter(Boolean);
      setCreateModalError(`Completá los siguientes campos: ${missing.join(', ')}.`);
      return;
    }
    setCreateFieldErrors({});
    setCreateModalError('');
    setSaving(true);
    try {
      const body: Record<string, any> = {
        fullName: form.fullName.trim(),
        username: form.username.trim().toLowerCase(),
        password: form.password,
        role: form.profileType,
        permissions: DEFAULT_PERMISSIONS[form.profileType],
      };
      if (!isExternal(form.profileType)) {
        body.storeId = Number(form.storeId);
      } else {
        body.email = form.email.trim();
        if (form.selectedStoreIds.length > 0) {
          body.storeIds = form.selectedStoreIds;
        }
      }
      await axios.post(`${API}/api/v2/users`, body);
      setSnackbar('Usuario creado correctamente.');
      setCreateModal(false);
      setForm(EMPTY_FORM);
      loadAll();
    } catch (e: any) {
      setCreateModalError(e.response?.data?.error || 'No se pudo crear el usuario. Intentá de nuevo.');
    } finally { setSaving(false); }
  };

  // ── Suspender / Activar ────────────────────────────────────────────────────

  const handleSuspend = (user: AppUser) => {
    askConfirm(
      'Suspender usuario',
      `¿Suspender a "${user.fullName}"? No podrá iniciar sesión hasta que se reactive.`,
      async () => {
        try {
          await axios.put(`${API}/api/v2/users/${user.id}/suspend`);
          setSnackbar(`${user.fullName} suspendido`);
          loadAll();
        } catch (e: any) { setSnackbar(e.response?.data?.error || 'Error'); }
        finally { setConfirmDlg(null); }
      }
    );
  };

  const handleActivate = (user: AppUser) => {
    askConfirm(
      'Activar usuario',
      `¿Reactivar el acceso de "${user.fullName}"?`,
      async () => {
        try {
          await axios.put(`${API}/api/v2/users/${user.id}/activate`);
          setSnackbar(`${user.fullName} activado`);
          loadAll();
        } catch (e: any) { setSnackbar(e.response?.data?.error || 'Error'); }
        finally { setConfirmDlg(null); }
      }
    );
  };

  // ── Reasignar local ────────────────────────────────────────────────────────

  const handleReassign = async () => {
    if (!reassignStoreId) {
      setReassignStoreError(true);
      setReassignError('Seleccioná un local para reasignar al usuario.');
      return;
    }
    setReassignStoreError(false);
    setReassignError('');
    setReassigning(true);
    try {
      await axios.put(`${API}/api/v2/users/${reassignModal!.id}/reassign`, { storeId: Number(reassignStoreId) });
      setSnackbar('Local reasignado correctamente');
      setReassignModal(null);
      setReassignStoreId('');
      loadAll();
    } catch (e: any) { setReassignError(e.response?.data?.error || 'No se pudo reasignar el local. Intentá de nuevo.'); }
    finally { setReassigning(false); }
  };

  // ── Reset password ─────────────────────────────────────────────────────────

  const handleResetPassword = async () => {
    if (!newPassword.trim()) {
      setResetPwdError(true);
      setResetError('La nueva contraseña es obligatoria.');
      return;
    }
    setResetPwdError(false);
    setResetError('');
    setResetting(true);
    try {
      await axios.put(`${API}/api/v2/users/${resetModal!.id}/reset-password`, { password: newPassword });
      setSnackbar('Contraseña actualizada correctamente');
      setResetModal(null);
      setNewPassword('');
      loadAll();
    } catch (e: any) { setResetError(e.response?.data?.error || 'No se pudo cambiar la contraseña. Intentá de nuevo.'); }
    finally { setResetting(false); }
  };

  // ── Permisos ───────────────────────────────────────────────────────────────

  const handlePermissionsSave = async () => {
    setSavingPerms(true);
    setPermsError('');
    try {
      await axios.put(`${API}/api/v2/users/${permissionsModal!.id}/permissions`, { permissions: editPerms });
      setSnackbar(`Permisos de ${permissionsModal!.fullName} actualizados`);
      setPermissionsModal(null);
      loadAll();
    } catch (e: any) {
      setPermsError(e.response?.data?.error || 'No se pudieron guardar los permisos.');
    } finally { setSavingPerms(false); }
  };

  // ── Acceso a locales ──────────────────────────────────────────────────────

  const handleStoreAccessSave = async () => {
    setSavingStoreAccess(true);
    setStoreAccessError('');
    try {
      await axios.put(`${API}/api/v2/users/${storeAccessModal!.id}/store-access`, { storeIds: editStoreIds });
      setSnackbar(`Acceso a locales de ${storeAccessModal!.fullName} actualizado`);
      setStoreAccessModal(null);
      loadAll();
    } catch (e: any) {
      setStoreAccessError(e.response?.data?.error || 'No se pudo actualizar el acceso a locales.');
    } finally { setSavingStoreAccess(false); }
  };

  // ── Eliminar ───────────────────────────────────────────────────────────────

  const handleDelete = (user: AppUser) => {
    askConfirm(
      'Eliminar usuario',
      `¿Eliminar permanentemente a "${user.fullName}"? No podrá volver a iniciar sesión.`,
      async () => {
        try {
          await axios.delete(`${API}/api/v2/users/${user.id}`);
          setSnackbar('Usuario eliminado');
          loadAll();
        } catch (e: any) { setSnackbar(e.response?.data?.error || 'Error al eliminar'); }
        finally { setConfirmDlg(null); }
      }
    );
  };

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <View style={styles.root}>

      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>👥 Usuarios</Text>
        <Button mode="contained" onPress={() => setCreateModal(true)} buttonColor={COLOR.brand} textColor={COLOR.inkOnBrand} style={{ borderRadius: 10 }}>
          + Nuevo usuario
        </Button>
      </View>

      {/* Tabla */}
      {loading ? (
        <ActivityIndicator size="large" color={COLOR.brand} style={{ marginTop: 40 }} />
      ) : users.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyIcon}>👤</Text>
          <Text style={styles.emptyText}>No hay usuarios creados aún.</Text>
          <Text style={styles.emptySub}>Creá el primer usuario con el botón de arriba.</Text>
        </View>
      ) : (
        <ScrollView>
          {/* Header tabla */}
          {isDesktop && (
            <View style={[styles.row, styles.rowHeader]}>
              <Text style={[styles.cell, styles.cellName, styles.colHeader]}>Nombre</Text>
              <Text style={[styles.cell, styles.cellUser, styles.colHeader]}>Usuario</Text>
              <Text style={[styles.cell, styles.cellRole, styles.colHeader]}>Tipo</Text>
              <Text style={[styles.cell, styles.cellStore, styles.colHeader]}>Local</Text>
              <Text style={[styles.cell, styles.cellStatus, styles.colHeader]}>Estado</Text>
              <Text style={[styles.cell, styles.cellActions, styles.colHeader]}>Acciones</Text>
            </View>
          )}

          {users.map(user => (
            isDesktop ? (
              /* ── Desktop: tabla ── */
              <View key={user.id} style={[styles.row, user.status === 'SUSPENDED' && styles.rowSuspended]}>
                <View style={[styles.cell, styles.cellName]}>
                  <Text style={styles.userName}>{user.fullName}</Text>
                </View>
                <Text style={[styles.cell, styles.cellUser, styles.metaText]}>@{user.username}</Text>
                <View style={[styles.cell, styles.cellRole]}>
                  <View style={[styles.roleBadge, { backgroundColor: (ROLE_COLOR[user.role] ?? '#6B7280') + '18', borderColor: (ROLE_COLOR[user.role] ?? '#6B7280') + '44' }]}>
                    <Text style={[styles.roleText, { color: ROLE_COLOR[user.role] ?? '#6B7280' }]}>{ROLE_LABEL[user.role] ?? user.role}</Text>
                  </View>
                </View>
                <Text style={[styles.cell, styles.cellStore, styles.metaText]}>
                  {isExternal(user.role as ProfileType)
                    ? (user.storeIds?.length > 0 ? `${user.storeIds.length} local${user.storeIds.length !== 1 ? 'es' : ''}` : 'Todos')
                    : (user.storeName ?? '—')}
                </Text>
                <View style={[styles.cell, styles.cellStatus]}>
                  <View style={[styles.statusBadge, { backgroundColor: statusColor(user.status) + '18', borderColor: statusColor(user.status) + '44' }]}>
                    <Text style={[styles.statusText, { color: statusColor(user.status) }]}>{statusLabel(user.status)}</Text>
                  </View>
                </View>
                <View style={[styles.cell, styles.cellActions]}>
                  <View style={styles.actionItem}>
                    {user.status === 'ACTIVE'
                      ? <IconButton icon="pause-circle" size={20} iconColor={COLOR.warn} onPress={() => handleSuspend(user)} style={{ margin: 0 }} />
                      : <IconButton icon="play-circle" size={20} iconColor={COLOR.income} onPress={() => handleActivate(user)} style={{ margin: 0 }} />}
                    <Text style={styles.actionLabel}>{user.status === 'ACTIVE' ? 'Suspender' : 'Activar'}</Text>
                  </View>
                  <View style={styles.actionItem}>
                    <IconButton icon="shield-edit" size={20} iconColor={COLOR.brand} onPress={() => { setPermissionsModal(user); setEditPerms(user.permissions ?? []); setPermsError(''); }} style={{ margin: 0 }} />
                    <Text style={styles.actionLabel}>Permisos</Text>
                  </View>
                  {!isExternal(user.role as ProfileType) ? (
                    <View style={styles.actionItem}>
                      <IconButton icon="store-edit" size={20} iconColor={COLOR.info} onPress={() => { setReassignModal(user); setReassignStoreId(String(user.storeId)); }} style={{ margin: 0 }} />
                      <Text style={styles.actionLabel}>Local</Text>
                    </View>
                  ) : (
                    <View style={styles.actionItem}>
                      <IconButton icon="map-marker-multiple" size={20} iconColor={COLOR.info} onPress={() => { setStoreAccessModal(user); setEditStoreIds(user.storeIds ?? []); setStoreAccessError(''); }} style={{ margin: 0 }} />
                      <Text style={styles.actionLabel}>Locales</Text>
                    </View>
                  )}
                  <View style={styles.actionItem}>
                    <IconButton icon="lock-reset" size={20} iconColor={COLOR.ink2} onPress={() => { setResetModal(user); setNewPassword(''); }} style={{ margin: 0 }} />
                    <Text style={styles.actionLabel}>Clave</Text>
                  </View>
                  <View style={styles.actionItem}>
                    <IconButton icon="delete" size={20} iconColor={COLOR.expense} onPress={() => handleDelete(user)} style={{ margin: 0 }} />
                    <Text style={styles.actionLabel}>Eliminar</Text>
                  </View>
                </View>
              </View>
            ) : (
              /* ── Mobile: card ── */
              <View key={user.id} style={[styles.mobileCard, user.status === 'SUSPENDED' && styles.rowSuspended]}>
                {/* Fila 1: nombre + estado + tipo */}
                <View style={styles.mobileCardTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.userName} numberOfLines={1}>{user.fullName}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                      <Text style={[styles.userMeta, { flex: 1 }]} numberOfLines={1}>
                        @{user.username}
                        {isExternal(user.role as ProfileType)
                          ? ` · ${user.storeIds?.length > 0 ? `${user.storeIds.length} local${user.storeIds.length !== 1 ? 'es' : ''}` : 'Todos'}`
                          : (user.storeName ? ` · ${user.storeName}` : '')}
                      </Text>
                      <View style={[styles.roleBadge, { backgroundColor: (ROLE_COLOR[user.role] ?? '#6B7280') + '18', borderColor: (ROLE_COLOR[user.role] ?? '#6B7280') + '44' }]}>
                        <Text style={[styles.roleText, { color: ROLE_COLOR[user.role] ?? '#6B7280' }]}>{ROLE_LABEL[user.role] ?? user.role}</Text>
                      </View>
                    </View>
                  </View>
                  <View style={[styles.statusBadge, { backgroundColor: statusColor(user.status) + '18', borderColor: statusColor(user.status) + '44' }]}>
                    <Text style={[styles.statusText, { color: statusColor(user.status) }]}>{statusLabel(user.status)}</Text>
                  </View>
                </View>
                {/* Fila 2: acciones */}
                <View style={styles.mobileCardActions}>
                  <View style={styles.actionItem}>
                    {user.status === 'ACTIVE'
                      ? <IconButton icon="pause-circle" size={22} iconColor={COLOR.warn} onPress={() => handleSuspend(user)} style={{ margin: 0 }} />
                      : <IconButton icon="play-circle" size={22} iconColor={COLOR.income} onPress={() => handleActivate(user)} style={{ margin: 0 }} />}
                    <Text style={styles.actionLabel}>{user.status === 'ACTIVE' ? 'Suspender' : 'Activar'}</Text>
                  </View>
                  <View style={styles.actionItem}>
                    <IconButton icon="shield-edit" size={22} iconColor={COLOR.brand} onPress={() => { setPermissionsModal(user); setEditPerms(user.permissions ?? []); setPermsError(''); }} style={{ margin: 0 }} />
                    <Text style={styles.actionLabel}>Permisos</Text>
                  </View>
                  {!isExternal(user.role as ProfileType) ? (
                    <View style={styles.actionItem}>
                      <IconButton icon="store-edit" size={22} iconColor={COLOR.info} onPress={() => { setReassignModal(user); setReassignStoreId(String(user.storeId)); }} style={{ margin: 0 }} />
                      <Text style={styles.actionLabel}>Local</Text>
                    </View>
                  ) : (
                    <View style={styles.actionItem}>
                      <IconButton icon="map-marker-multiple" size={22} iconColor={COLOR.info} onPress={() => { setStoreAccessModal(user); setEditStoreIds(user.storeIds ?? []); setStoreAccessError(''); }} style={{ margin: 0 }} />
                      <Text style={styles.actionLabel}>Locales</Text>
                    </View>
                  )}
                  <View style={styles.actionItem}>
                    <IconButton icon="lock-reset" size={22} iconColor={COLOR.ink2} onPress={() => { setResetModal(user); setNewPassword(''); }} style={{ margin: 0 }} />
                    <Text style={styles.actionLabel}>Clave</Text>
                  </View>
                  <View style={styles.actionItem}>
                    <IconButton icon="delete" size={22} iconColor={COLOR.expense} onPress={() => handleDelete(user)} style={{ margin: 0 }} />
                    <Text style={styles.actionLabel}>Eliminar</Text>
                  </View>
                </View>
              </View>
            )
          ))}
        </ScrollView>
      )}

      {/* ── Modal crear usuario ── */}
      <Modal visible={createModal} transparent animationType="fade" onRequestClose={() => setCreateModal(false)}>
        <View style={styles.overlay}>
          <ScrollView showsVerticalScrollIndicator={false} style={{ scrollbarWidth: 'none' } as any} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 16 }}>
            <View style={[styles.modal, { width: '100%', maxWidth: 480 }]}>
              <Text style={styles.modalTitle}>Nuevo usuario</Text>

              {/* Selector de tipo de perfil */}
              <Text style={styles.fieldLabel}>Tipo de usuario *</Text>
              <View style={styles.profileGrid}>
                {PROFILE_OPTIONS.map(opt => {
                  const isActive = form.profileType === opt.value;
                  return (
                    <TouchableOpacity
                      key={opt.value}
                      style={[styles.profileCard, isActive && styles.profileCardActive]}
                      onPress={() => {
                        setForm(p => ({ ...p, profileType: opt.value, storeId: '', selectedStoreIds: [], email: '' }));
                        setCreateFieldErrors({});
                        setCreateModalError('');
                      }}
                    >
                      <MaterialCommunityIcons
                        name={opt.icon}
                        size={22}
                        color={isActive ? COLOR.brand : COLOR.ink2}
                      />
                      <Text style={[styles.profileCardLabel, isActive && styles.profileCardLabelActive]}>
                        {opt.label}
                      </Text>
                      <Text style={[styles.profileCardAccess, isActive && styles.profileCardAccessActive]} numberOfLines={3}>
                        {profileAccessLabel(opt.value)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {/* Descripción completa del rol seleccionado */}
              <View style={styles.profileDescBox}>
                <MaterialCommunityIcons name="information-outline" size={13} color={COLOR.inkMute} />
                <Text style={styles.profileDesc}>
                  {PROFILE_OPTIONS.find(o => o.value === form.profileType)?.desc}
                </Text>
              </View>

              {/* Campos comunes */}
              <TextInput
                label="Nombre completo *" value={form.fullName}
                onChangeText={v => { setForm(p => ({ ...p, fullName: v })); if (v.trim()) setCreateFieldErrors(p => ({ ...p, fullName: false })); }}
                mode="outlined" style={styles.input} autoComplete="off"
                error={!!createFieldErrors.fullName}
                outlineColor={createFieldErrors.fullName ? COLOR.expense : undefined}
                activeOutlineColor={createFieldErrors.fullName ? COLOR.expense : COLOR.brand}
              />
              {createFieldErrors.fullName && <Text style={styles.fieldErrorText}>El nombre completo es obligatorio</Text>}

              <TextInput
                label="Username *" value={form.username}
                onChangeText={v => { setForm(p => ({ ...p, username: v.toLowerCase().replace(/\s+/g, '.') })); if (v.trim()) setCreateFieldErrors(p => ({ ...p, username: false })); }}
                mode="outlined" style={styles.input} autoCapitalize="none" autoComplete="off"
                error={!!createFieldErrors.username}
                outlineColor={createFieldErrors.username ? COLOR.expense : undefined}
                activeOutlineColor={createFieldErrors.username ? COLOR.expense : COLOR.brand}
              />
              {createFieldErrors.username && <Text style={styles.fieldErrorText}>El username es obligatorio</Text>}

              <TextInput
                label="Contraseña temporal *" value={form.password}
                onChangeText={v => { setForm(p => ({ ...p, password: v })); if (v) setCreateFieldErrors(p => ({ ...p, password: false })); }}
                mode="outlined" style={styles.input}
                secureTextEntry={!showPassword}
                autoComplete="new-password"
                error={!!createFieldErrors.password}
                outlineColor={createFieldErrors.password ? COLOR.expense : undefined}
                activeOutlineColor={createFieldErrors.password ? COLOR.expense : COLOR.brand}
                right={<TextInput.Icon icon={showPassword ? 'eye-off' : 'eye'} onPress={() => setShowPassword(v => !v)} />}
              />
              {createFieldErrors.password && <Text style={styles.fieldErrorText}>La contraseña es obligatoria</Text>}

              {/* Email — solo para perfiles externos */}
              {isExternal(form.profileType) && (
                <>
                  <TextInput
                    label="Email *" value={form.email}
                    onChangeText={v => { setForm(p => ({ ...p, email: v })); if (v.trim()) setCreateFieldErrors(p => ({ ...p, email: false })); }}
                    mode="outlined" style={styles.input} autoCapitalize="none" keyboardType="email-address" autoComplete="email"
                    error={!!createFieldErrors.email}
                    outlineColor={createFieldErrors.email ? COLOR.expense : undefined}
                    activeOutlineColor={createFieldErrors.email ? COLOR.expense : COLOR.brand}
                  />
                  {createFieldErrors.email && <Text style={styles.fieldErrorText}>El email es obligatorio</Text>}
                </>
              )}

              {/* Selector de local — para CAJERO y ENCARGADO (un local, obligatorio) */}
              {!isExternal(form.profileType) && (
                <>
                  <Text style={[styles.fieldLabel, createFieldErrors.storeId && { color: COLOR.expense }]}>Local *</Text>
                  <View style={[styles.storeSelector, createFieldErrors.storeId && { borderColor: COLOR.expense, borderWidth: 1, borderRadius: 8, padding: 4 }]}>
                    {stores.map(s => (
                      <TouchableOpacity
                        key={s.id}
                        style={[styles.storeChip, form.storeId === String(s.id) && styles.storeChipActive]}
                        onPress={() => { setForm(p => ({ ...p, storeId: String(s.id) })); setCreateFieldErrors(p => ({ ...p, storeId: false })); setCreateModalError(''); }}
                      >
                        <Text style={[styles.storeChipText, form.storeId === String(s.id) && styles.storeChipTextActive]}>
                          {s.name}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  {createFieldErrors.storeId && <Text style={styles.fieldErrorText}>Seleccioná un local</Text>}
                </>
              )}

              {/* Multi-selector de locales — solo para perfiles externos (opcional) */}
              {isExternal(form.profileType) && stores.length > 0 && (
                <>
                  <Text style={styles.fieldLabel}>Acceso a locales (opcional)</Text>
                  <Text style={styles.fieldHint}>Dejalo vacío para dar acceso a todos los locales.</Text>
                  <View style={styles.storeSelector}>
                    {stores.map(s => {
                      const selected = form.selectedStoreIds.includes(s.id);
                      return (
                        <TouchableOpacity
                          key={s.id}
                          style={[styles.storeChip, selected && styles.storeChipActive]}
                          onPress={() => setForm(p => ({
                            ...p,
                            selectedStoreIds: selected
                              ? p.selectedStoreIds.filter(id => id !== s.id)
                              : [...p.selectedStoreIds, s.id],
                          }))}
                        >
                          <Text style={[styles.storeChipText, selected && styles.storeChipTextActive]}>
                            {selected ? '✓ ' : ''}{s.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              )}

              {/* Nota de permisos */}
              <View style={styles.permissionsNote}>
                <MaterialCommunityIcons name="shield-check-outline" size={14} color={COLOR.inkMute} />
                <Text style={styles.roleNote}>
                  {DEFAULT_PERMISSIONS[form.profileType].length === 0
                    ? 'Acceso completo al sistema'
                    : `Permisos asignados automáticamente: ${DEFAULT_PERMISSIONS[form.profileType].join(', ')}`}
                </Text>
              </View>

              {!!createModalError && (
                <View style={styles.modalErrorBanner}>
                  <MaterialCommunityIcons name="alert-circle-outline" size={18} color={COLOR.expense} />
                  <Text style={styles.modalErrorText}>{createModalError}</Text>
                </View>
              )}

              <View style={styles.modalActions}>
                <Button mode="outlined" onPress={() => { setCreateModal(false); setForm(EMPTY_FORM); setCreateFieldErrors({}); setCreateModalError(''); }} style={{ flex: 1 }}>Cancelar</Button>
                <Button mode="contained" onPress={handleCreate} loading={saving} buttonColor={COLOR.brand} textColor={COLOR.inkOnBrand} style={{ flex: 1 }}>Crear usuario</Button>
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* ── Modal reasignar local ── */}
      <Modal visible={!!reassignModal} transparent animationType="fade" onRequestClose={() => { setReassignModal(null); setReassignError(''); setReassignStoreError(false); }}>
        <View style={styles.overlay}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>Reasignar local</Text>
            <Text style={styles.modalSub}>{reassignModal?.fullName}</Text>
            <Text style={[styles.fieldLabel, reassignStoreError && { color: COLOR.expense }]}>Seleccioná el nuevo local:</Text>
            <View style={[styles.storeSelector, reassignStoreError && { borderColor: COLOR.expense, borderWidth: 1, borderRadius: 8, padding: 4 }]}>
              {stores.map(s => (
                <TouchableOpacity
                  key={s.id}
                  style={[styles.storeChip, reassignStoreId === String(s.id) && styles.storeChipActive]}
                  onPress={() => { setReassignStoreId(String(s.id)); setReassignStoreError(false); setReassignError(''); }}
                >
                  <Text style={[styles.storeChipText, reassignStoreId === String(s.id) && styles.storeChipTextActive]}>
                    {s.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            {reassignStoreError && <Text style={styles.fieldErrorText}>Seleccioná un local</Text>}
            {!!reassignError && (
              <View style={styles.modalErrorBanner}>
                <MaterialCommunityIcons name="alert-circle-outline" size={18} color={COLOR.expense} />
                <Text style={styles.modalErrorText}>{reassignError}</Text>
              </View>
            )}
            <View style={styles.modalActions}>
              <Button mode="outlined" onPress={() => { setReassignModal(null); setReassignError(''); setReassignStoreError(false); }} style={{ flex: 1 }}>Cancelar</Button>
              <Button mode="contained" onPress={handleReassign} loading={reassigning} buttonColor={COLOR.info} textColor={COLOR.white} style={{ flex: 1 }}>Reasignar</Button>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Modal reset password ── */}
      <Modal visible={!!resetModal} transparent animationType="fade" onRequestClose={() => { setResetModal(null); setNewPassword(''); setResetError(''); setResetPwdError(false); }}>
        <View style={styles.overlay}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>Cambiar contraseña</Text>
            <Text style={styles.modalSub}>{resetModal?.fullName} (@{resetModal?.username})</Text>
            <TextInput
              label="Nueva contraseña *" value={newPassword}
              onChangeText={v => { setNewPassword(v); if (v.trim()) { setResetPwdError(false); setResetError(''); } }}
              mode="outlined" style={[styles.input, { marginTop: 12 }]}
              secureTextEntry={!showNewPwd}
              error={resetPwdError}
              outlineColor={resetPwdError ? COLOR.expense : undefined}
              activeOutlineColor={resetPwdError ? COLOR.expense : COLOR.brand}
              right={<TextInput.Icon icon={showNewPwd ? 'eye-off' : 'eye'} onPress={() => setShowNewPwd(v => !v)} />}
            />
            {resetPwdError && <Text style={styles.fieldErrorText}>La contraseña es obligatoria</Text>}
            {!!resetError && (
              <View style={styles.modalErrorBanner}>
                <MaterialCommunityIcons name="alert-circle-outline" size={18} color={COLOR.expense} />
                <Text style={styles.modalErrorText}>{resetError}</Text>
              </View>
            )}
            <View style={styles.modalActions}>
              <Button mode="outlined" onPress={() => { setResetModal(null); setNewPassword(''); setResetError(''); setResetPwdError(false); }} style={{ flex: 1 }}>Cancelar</Button>
              <Button mode="contained" onPress={handleResetPassword} loading={resetting} buttonColor={COLOR.brand} textColor={COLOR.inkOnBrand} style={{ flex: 1 }}>Guardar</Button>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Modal permisos ── */}
      <Modal visible={!!permissionsModal} transparent animationType="fade" onRequestClose={() => { setPermissionsModal(null); setPermsError(''); }}>
        <View style={styles.overlay}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
            <View style={[styles.modal, { maxWidth: 460, alignSelf: 'center', width: '100%' }]}>
              <Text style={styles.modalTitle}>Permisos de acceso</Text>
              <Text style={styles.modalSub}>{permissionsModal?.fullName} · {ROLE_LABEL[permissionsModal?.role ?? ''] ?? permissionsModal?.role}</Text>

              {/* Badge: acceso total cuando permissions vacío */}
              {editPerms.length === 0 && (
                <View style={styles.permAccessTotalBadge}>
                  <MaterialCommunityIcons name="shield-check" size={16} color={COLOR.brand} />
                  <Text style={styles.permAccessTotalText}>Acceso total (sin restricciones)</Text>
                </View>
              )}

              <Text style={styles.permSectionNote}>
                Activá los módulos a los que este usuario puede acceder. Si dejás todo desactivado, el usuario tendrá acceso completo al sistema.
              </Text>

              {ALL_PERMISSIONS.map(p => {
                const enabled = editPerms.includes(p.key);
                const togglePerm = () => {
                  if (enabled) {
                    // Si se desactiva INVENTORY_WRITE, también desactivar INVENTORY_READ
                    if (p.key === 'INVENTORY_WRITE') {
                      setEditPerms(prev => prev.filter(k => k !== 'INVENTORY_WRITE' && k !== 'INVENTORY_READ'));
                    } else {
                      setEditPerms(prev => prev.filter(k => k !== p.key));
                    }
                  } else {
                    // Si se activa INVENTORY_WRITE, también activar INVENTORY_READ
                    if (p.key === 'INVENTORY_WRITE') {
                      setEditPerms(prev => Array.from(new Set([...prev, 'INVENTORY_READ', 'INVENTORY_WRITE'])));
                    } else {
                      setEditPerms(prev => [...prev, p.key]);
                    }
                  }
                };
                return (
                  <TouchableOpacity
                    key={p.key}
                    style={[styles.permRow, enabled && styles.permRowActive]}
                    onPress={togglePerm}
                    activeOpacity={0.7}
                  >
                    <MaterialCommunityIcons name={p.icon as any} size={20} color={enabled ? COLOR.brand : COLOR.inkMute} style={{ width: 28 }} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.permLabel, enabled && styles.permLabelActive]}>{p.label}</Text>
                      <Text style={styles.permDesc}>{p.desc}</Text>
                    </View>
                    <View style={[styles.permToggle, enabled && styles.permToggleOn]}>
                      <View style={[styles.permThumb, enabled && styles.permThumbOn]} />
                    </View>
                  </TouchableOpacity>
                );
              })}

              {!!permsError && (
                <View style={styles.modalErrorBanner}>
                  <MaterialCommunityIcons name="alert-circle-outline" size={18} color={COLOR.expense} />
                  <Text style={styles.modalErrorText}>{permsError}</Text>
                </View>
              )}
              <View style={styles.modalActions}>
                <Button mode="outlined" onPress={() => { setPermissionsModal(null); setPermsError(''); }} style={{ flex: 1 }}>Cancelar</Button>
                <Button mode="contained" onPress={handlePermissionsSave} loading={savingPerms} buttonColor={COLOR.brand} textColor={COLOR.inkOnBrand} style={{ flex: 1 }}>Guardar</Button>
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* ── Modal acceso a locales ── */}
      <Modal visible={!!storeAccessModal} transparent animationType="fade" onRequestClose={() => { setStoreAccessModal(null); setStoreAccessError(''); }}>
        <View style={styles.overlay}>
          <View style={[styles.modal, { maxWidth: 420 }]}>
            <Text style={styles.modalTitle}>Acceso a locales</Text>
            <Text style={styles.modalSub}>{storeAccessModal?.fullName} · {ROLE_LABEL[storeAccessModal?.role ?? ''] ?? storeAccessModal?.role}</Text>
            <Text style={[styles.fieldHint, { marginBottom: 8 }]}>Dejalo vacío para dar acceso a todos los locales.</Text>

            {stores.map(s => {
              const selected = editStoreIds.includes(s.id);
              return (
                <TouchableOpacity
                  key={s.id}
                  style={styles.permRow}
                  onPress={() => setEditStoreIds(prev =>
                    selected ? prev.filter(id => id !== s.id) : [...prev, s.id]
                  )}
                  activeOpacity={0.7}
                >
                  <MaterialCommunityIcons name="store-outline" size={20} color={selected ? COLOR.info : COLOR.inkMute} style={{ width: 28 }} />
                  <Text style={[styles.permLabel, selected && { color: COLOR.info, fontWeight: FONT_WEIGHT.semibold as any }]}>{s.name}</Text>
                  <View style={[styles.permToggle, selected && { backgroundColor: COLOR.info }]}>
                    <View style={[styles.permThumb, selected && styles.permThumbOn]} />
                  </View>
                </TouchableOpacity>
              );
            })}

            {!!storeAccessError && (
              <View style={styles.modalErrorBanner}>
                <MaterialCommunityIcons name="alert-circle-outline" size={18} color={COLOR.expense} />
                <Text style={styles.modalErrorText}>{storeAccessError}</Text>
              </View>
            )}
            <View style={styles.modalActions}>
              <Button mode="outlined" onPress={() => { setStoreAccessModal(null); setStoreAccessError(''); }} style={{ flex: 1 }}>Cancelar</Button>
              <Button mode="contained" onPress={handleStoreAccessSave} loading={savingStoreAccess} buttonColor={COLOR.info} textColor={COLOR.white} style={{ flex: 1 }}>Guardar</Button>
            </View>
          </View>
        </View>
      </Modal>

      <ConfirmDialog
        visible={!!confirmDlg}
        title={confirmDlg?.title ?? ''}
        message={confirmDlg?.message ?? ''}
        confirmLabel="Sí, confirmar"
        onConfirm={() => confirmDlg?.onConfirm()}
        onCancel={() => setConfirmDlg(null)}
      />
      <Snackbar visible={!!snackbar} onDismiss={() => setSnackbar('')} duration={3000}>{snackbar}</Snackbar>
    </View>
  );
}

// ─── Estilos ─────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root:           { flex: 1, backgroundColor: COLOR.bg },

  header:         { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: SPACE.s2, padding: SPACE.s4, backgroundColor: COLOR.surface, borderBottomWidth: 1, borderBottomColor: COLOR.border },
  headerTitle:    { fontSize: FONT_SIZE.h1, fontWeight: FONT_WEIGHT.bold as any, color: COLOR.ink },

  empty:          { flex: 1, justifyContent: 'center', alignItems: 'center', gap: SPACE.s2, padding: SPACE.s8 },
  emptyIcon:      { fontSize: 40 },
  emptyText:      { fontSize: FONT_SIZE.h3, fontWeight: FONT_WEIGHT.bold as any, color: COLOR.ink },
  emptySub:       { fontSize: FONT_SIZE.label, color: COLOR.inkMute },

  rowHeader:      { backgroundColor: COLOR.surface2, borderBottomWidth: 2, borderBottomColor: COLOR.border },
  row:            { flexDirection: 'row', alignItems: 'center', backgroundColor: COLOR.surface, borderBottomWidth: 1, borderBottomColor: COLOR.border, paddingHorizontal: SPACE.s1, minHeight: 56 },
  rowSuspended:   { opacity: 0.6, backgroundColor: COLOR.bgAlt },
  cell:           { paddingHorizontal: SPACE.s2, paddingVertical: SPACE.s2 },
  cellName:       { flex: 1 },
  cellUser:       { width: 130 },
  cellRole:       { width: 100 },
  cellStore:      { width: 100 },
  cellStatus:     { width: 100 },
  cellActions:    { flexDirection: 'row', alignItems: 'flex-start', width: 240 },
  actionItem:     { alignItems: 'center', minWidth: 44 },
  actionLabel:    { fontSize: 9, color: COLOR.inkMute, textAlign: 'center', marginTop: -4, lineHeight: 11 },
  colHeader:      { fontSize: FONT_SIZE.caption, fontWeight: FONT_WEIGHT.bold as any, color: COLOR.inkMute } as any,

  userName:       { fontSize: FONT_SIZE.label, fontWeight: FONT_WEIGHT.bold as any, color: COLOR.ink },
  userMeta:       { fontSize: FONT_SIZE.caption, color: COLOR.inkMute, fontWeight: FONT_WEIGHT.medium as any, marginTop: 2 },
  metaText:       { fontSize: FONT_SIZE.label, color: COLOR.ink2, fontWeight: FONT_WEIGHT.medium as any },

  statusBadge:    { borderRadius: RADIUS.r1, paddingHorizontal: SPACE.s2, paddingVertical: 4, borderWidth: 1, alignSelf: 'flex-start' },
  statusText:     { fontSize: FONT_SIZE.caption, fontWeight: FONT_WEIGHT.bold as any },

  overlay:        { flex: 1, backgroundColor: COLOR.overlay, justifyContent: 'center', alignItems: 'center' },
  modal:          { backgroundColor: COLOR.surface, borderRadius: RADIUS.r4, padding: SPACE.s5, width: '92%', maxWidth: 440, gap: SPACE.s1 },
  modalTitle:     { fontSize: FONT_SIZE.h1, fontWeight: FONT_WEIGHT.bold as any, color: COLOR.ink, marginBottom: SPACE.s1 },
  modalSub:       { fontSize: FONT_SIZE.label, color: COLOR.ink2, fontWeight: FONT_WEIGHT.semibold as any, marginBottom: SPACE.s2 },
  modalActions:     { flexDirection: 'row', gap: SPACE.s2, marginTop: SPACE.s3 },
  modalErrorBanner: { flexDirection: 'row', alignItems: 'center', gap: SPACE.s2, backgroundColor: '#FEE2E2', borderRadius: RADIUS.r2, padding: SPACE.s3, marginTop: SPACE.s2, borderLeftWidth: 3, borderLeftColor: COLOR.expense },
  modalErrorText:   { flex: 1, fontSize: FONT_SIZE.label, color: '#991B1B', fontWeight: FONT_WEIGHT.semibold as any },
  fieldErrorText:   { fontSize: FONT_SIZE.caption, color: COLOR.expense, marginTop: -SPACE.s2, marginBottom: SPACE.s2, marginLeft: 4 },
  input:          { marginBottom: SPACE.s2 },
  fieldLabel:     { fontSize: FONT_SIZE.caption, fontWeight: FONT_WEIGHT.bold as any, color: COLOR.inkMute, marginBottom: SPACE.s2, marginTop: SPACE.s1 },

  storeSelector:  { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s2, marginBottom: SPACE.s3 },
  storeChip:      { paddingHorizontal: SPACE.s4, paddingVertical: SPACE.s2, borderRadius: RADIUS.full, backgroundColor: COLOR.bg, borderWidth: 1, borderColor: COLOR.border },
  storeChipActive:{ backgroundColor: COLOR.brand, borderColor: COLOR.brandDark },
  storeChipText:  { fontSize: FONT_SIZE.label, fontWeight: FONT_WEIGHT.semibold as any, color: COLOR.ink2 },
  storeChipTextActive: { color: COLOR.ink, fontWeight: FONT_WEIGHT.bold as any },

  roleBadge:      { borderRadius: RADIUS.r1, paddingHorizontal: SPACE.s2, paddingVertical: 3, borderWidth: 1, alignSelf: 'flex-start' },
  roleText:       { fontSize: FONT_SIZE.caption, fontWeight: FONT_WEIGHT.bold as any },

  profileGrid:    { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s2, marginBottom: SPACE.s2 },
  profileCard:    { flex: 1, flexBasis: '18%', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', paddingHorizontal: SPACE.s2, paddingVertical: SPACE.s3, borderRadius: RADIUS.r2, backgroundColor: COLOR.bg, borderWidth: 1, borderColor: COLOR.border, minWidth: 0, gap: SPACE.s1 },
  profileCardActive: { backgroundColor: COLOR.brandTint, borderColor: COLOR.brand, borderWidth: 2 },
  profileCardLabel: { fontSize: FONT_SIZE.caption, fontWeight: FONT_WEIGHT.semibold as any, color: COLOR.ink2, textAlign: 'center' as any },
  profileCardLabelActive: { color: COLOR.brandDeep, fontWeight: FONT_WEIGHT.bold as any },
  profileCardAccess: { fontSize: 9, color: COLOR.inkDisabled, textAlign: 'center' as any, lineHeight: 13 },
  profileCardAccessActive: { color: COLOR.brandDeep + 'BB' },
  profileDescBox:  { flexDirection: 'row', alignItems: 'flex-start', gap: SPACE.s1, marginBottom: SPACE.s3 },
  profileDesc:    { flex: 1, fontSize: FONT_SIZE.caption, color: COLOR.inkMute, fontStyle: 'italic' as any, lineHeight: 17 },

  fieldHint:      { fontSize: FONT_SIZE.caption, color: COLOR.inkMute, marginTop: -SPACE.s2, marginBottom: SPACE.s2 },
  permissionsNote: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACE.s1, marginBottom: SPACE.s1 },
  roleNote:       { flex: 1, fontSize: FONT_SIZE.caption, color: COLOR.inkMute },

  mobileCard:       { backgroundColor: COLOR.surface, borderBottomWidth: 1, borderBottomColor: COLOR.border, paddingHorizontal: SPACE.s4, paddingVertical: SPACE.s3, gap: SPACE.s2 },
  mobileCardTop:    { flexDirection: 'row', alignItems: 'center', gap: SPACE.s3 },
  mobileCardActions:{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, paddingTop: 2 },

  permRow:              { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLOR.border },
  permRowActive:        { backgroundColor: COLOR.brandTint },
  permLabel:            { fontSize: FONT_SIZE.label, color: COLOR.ink2, fontWeight: FONT_WEIGHT.medium as any },
  permLabelActive:      { color: COLOR.ink, fontWeight: FONT_WEIGHT.semibold as any },
  permDesc:             { fontSize: FONT_SIZE.caption, color: COLOR.inkMute, marginTop: 2 },
  permToggle:           { width: 40, height: 22, borderRadius: 11, backgroundColor: COLOR.border, justifyContent: 'center', paddingHorizontal: 2 },
  permToggleOn:         { backgroundColor: COLOR.brand },
  permThumb:            { width: 18, height: 18, borderRadius: 9, backgroundColor: COLOR.surface, alignSelf: 'flex-start' },
  permThumbOn:          { alignSelf: 'flex-end' },
  permSectionNote:      { fontSize: FONT_SIZE.caption, color: COLOR.inkMute, marginBottom: 8, marginTop: 4, lineHeight: 16 },
  permAccessTotalBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: COLOR.brandTint, borderRadius: 8, padding: 8, marginBottom: 8 },
  permAccessTotalText:  { fontSize: FONT_SIZE.label, color: COLOR.brand, fontWeight: FONT_WEIGHT.semibold as any },
});
