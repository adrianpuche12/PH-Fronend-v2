import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView,
  Image, Modal, useWindowDimensions, Animated, Platform, Pressable,
} from 'react-native';
import { IconButton } from 'react-native-paper';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { useAuth } from '../context/AuthContext';
import { useUIPreferences } from '../context/UIPreferencesContext';
import { COLOR, SPACE, RADIUS, FONT_SIZE, FONT_WEIGHT, SHADOW, BREAKPOINT } from '../theme';

// Tooltip custom liviano — no requiere Paper Provider
const SidebarTooltip = ({ label, children }: { label: string; children: React.ReactNode }) => {
  const [visible, setVisible] = useState(false);
  return (
    <View style={{ position: 'relative' }}>
      <Pressable
        onHoverIn={() => setVisible(true)}
        onHoverOut={() => setVisible(false)}
        onPress={() => setVisible(false)}
      >
        {children}
      </Pressable>
      {visible && (
        <View style={tooltipStyles.box} pointerEvents="none">
          <Text style={tooltipStyles.text}>{label}</Text>
        </View>
      )}
    </View>
  );
};

const tooltipStyles = StyleSheet.create({
  box: {
    position: 'absolute',
    left: 64,
    top: '50%' as any,
    transform: [{ translateY: -12 }],
    backgroundColor: COLOR.ink,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.r1,
    zIndex: 999,
    minWidth: 80,
  },
  text: {
    color: COLOR.white,
    fontSize: FONT_SIZE.label,
    fontWeight: FONT_WEIGHT.medium as any,
    whiteSpace: 'nowrap',
  } as any,
});

const SIDEBAR_W_EXPANDED  = 260;
const SIDEBAR_W_COLLAPSED = 88;
const ANIM_DURATION       = 250;

export type SidebarScreen =
  | 'home' | 'dashboard' | 'operations' | 'inventory' | 'stores'
  | 'sales' | 'salesHistory' | 'users' | 'forms';

interface MenuItem { key: SidebarScreen; label: string; icon: string }

const MENU_ADMIN: MenuItem[] = [
  { key: 'dashboard',    label: 'Dashboard',        icon: 'view-dashboard-outline' },
  { key: 'salesHistory', label: 'Historial ventas',  icon: 'receipt' },
  { key: 'inventory',    label: 'Inventario',        icon: 'package-variant' },
  { key: 'users',        label: 'Usuarios',          icon: 'account-multiple-outline' },
  { key: 'operations',   label: 'Operaciones',       icon: 'cog-outline' },
  { key: 'forms',        label: 'Nueva operación',   icon: 'plus-circle-outline' },
  { key: 'stores',       label: 'Locales',           icon: 'store-outline' },
];

const MENU_USER: MenuItem[] = [
  { key: 'sales',        label: 'Ventas',     icon: 'cart-outline' },
  { key: 'inventory',    label: 'Inventario', icon: 'package-variant' },
];

const buildUserMenu = (permissions: string[]): MenuItem[] => {
  const items: MenuItem[] = [...MENU_USER];
  if (permissions.includes('SALES_HISTORY')) {
    items.push({ key: 'salesHistory', label: 'Historial ventas', icon: 'receipt' });
  }
  return items;
};

// Mapeo de permisos de DB → pantallas del sidebar para KC admins con permisos específicos
const PERM_TO_SCREENS: Record<string, SidebarScreen[]> = {
  DASHBOARD:         ['dashboard'],
  SALES_HISTORY:     ['salesHistory'],
  INVENTORY:         ['inventory'],
  INVENTORY_READ:    ['inventory'],
  INVENTORY_WRITE:   ['inventory'],
  TRANSACTIONS:      ['operations', 'forms'],
  SALARY_PAYMENTS:   ['operations', 'forms'],
  SUPPLIER_PAYMENTS: ['operations', 'forms'],
  POS:               ['sales'],
  CATALOG:           ['inventory'],
};

const buildAdminMenu = (permissions: string[], appUserRole?: string | null): MenuItem[] => {
  // Roles restringidos (SOCIO, CONTADOR): filtrar por rol primero, luego por permisos
  if (appUserRole === 'SOCIO' || appUserRole === 'CONTADOR') {
    let items = MENU_ADMIN.filter(i => {
      if (i.key === 'users' || i.key === 'stores') return false;
      if (appUserRole === 'CONTADOR' && (i.key === 'inventory' || i.key === 'dashboard' || i.key === 'salesHistory')) return false;
      return true;
    });
    if (permissions.length > 0) {
      const allowedScreens = new Set<SidebarScreen>(
        permissions.flatMap(p => PERM_TO_SCREENS[p] ?? [])
      );
      items = items.filter(i => allowedScreens.has(i.key));
    }
    return items;
  }

  // permissions vacío = acceso total (semántica del sistema)
  if (permissions.length === 0) return MENU_ADMIN;

  const allowedScreens = new Set<SidebarScreen>();
  permissions.forEach(p => {
    (PERM_TO_SCREENS[p] ?? []).forEach(s => allowedScreens.add(s));
  });

  // MENU_ADMIN + ítem de Ventas (POS) para KC admins con permiso POS
  const POS_ITEM: MenuItem = { key: 'sales', label: 'Ventas', icon: 'cart-outline' };
  const allItems: MenuItem[] = [...MENU_ADMIN, POS_ITEM];
  const seen = new Set<SidebarScreen>();
  return allItems.filter(m => {
    if (!allowedScreens.has(m.key) || seen.has(m.key)) return false;
    seen.add(m.key);
    return true;
  });
};

// ─── Sidebar desktop colapsable ───────────────────────────────────────────────

const SidebarDesktop = ({ active, onSelect }: {
  active: SidebarScreen;
  onSelect: (s: SidebarScreen) => void;
}) => {
  const { logout, roles, permissions, appUserRole } = useAuth();
  const { sidebarCollapsed, toggleSidebar } = useUIPreferences();
  const isAdmin = roles.includes('admin');
  const menu = isAdmin ? buildAdminMenu(permissions, appUserRole) : buildUserMenu(permissions);

  // Animación de ancho
  const animW = useRef(new Animated.Value(
    sidebarCollapsed ? SIDEBAR_W_COLLAPSED : SIDEBAR_W_EXPANDED
  )).current;

  useEffect(() => {
    Animated.timing(animW, {
      toValue: sidebarCollapsed ? SIDEBAR_W_COLLAPSED : SIDEBAR_W_EXPANDED,
      duration: ANIM_DURATION,
      useNativeDriver: false,
    }).start();
  }, [sidebarCollapsed]);

  // Atajo Ctrl+B / Cmd+B (solo web)
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [toggleSidebar]);

  return (
    <Animated.View style={[styles.sidebar, { width: animW }]}>

      {/* ── Header ── */}
      <View style={styles.header}>
        <Image
          source={require('../assets/images/logo_proyecto_Humberto.jpg')}
          style={styles.logo}
        />
        {!sidebarCollapsed && (
          <View style={styles.brandText}>
            <Text style={styles.brandName} numberOfLines={1}>Pollos Hermanos</Text>
            <Text style={styles.brandSub}>Sistema de gestión</Text>
          </View>
        )}
        <TouchableOpacity style={styles.togglePin} onPress={toggleSidebar} activeOpacity={0.8}>
          <MaterialCommunityIcons
            name={sidebarCollapsed ? 'chevron-right' : 'chevron-left'}
            size={16}
            color={COLOR.brandDeep}
          />
        </TouchableOpacity>
      </View>

      {/* ── Menú ── */}
      <ScrollView style={styles.menuScroll} showsVerticalScrollIndicator={false}>
        {menu.map(item => {
          const isActive = active === item.key;
          if (sidebarCollapsed) {
            return (
              <TouchableOpacity
                key={item.key}
                style={[styles.menuItemCollapsed, isActive && styles.menuItemActive]}
                onPress={() => onSelect(item.key)}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons
                  name={item.icon}
                  size={20}
                  color={isActive ? COLOR.brandDeep : COLOR.ink2}
                />
                {isActive && <View style={styles.activeBar} />}
              </TouchableOpacity>
            );
          }
          return (
            <TouchableOpacity
              key={item.key}
              style={[styles.menuItem, isActive && styles.menuItemActive]}
              onPress={() => onSelect(item.key)}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons
                name={item.icon}
                size={20}
                color={isActive ? COLOR.brandDeep : COLOR.ink2}
              />
              <Text style={[styles.menuLabel, isActive && styles.menuLabelActive]}>
                {item.label}
              </Text>
              {isActive && <View style={styles.activeBar} />}
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* ── Logout ── */}
      <TouchableOpacity
        style={[styles.logoutBtn, sidebarCollapsed && styles.logoutBtnCollapsed]}
        onPress={logout}
        activeOpacity={0.7}
      >
        <MaterialCommunityIcons name="logout" size={18} color={COLOR.expense} />
        {!sidebarCollapsed && (
          <Text style={styles.logoutLabel}>Cerrar sesión</Text>
        )}
      </TouchableOpacity>
    </Animated.View>
  );
};

// ─── Sidebar mobile (drawer modal — igual que antes) ─────────────────────────

const SidebarMobile = ({ active, onSelect, visible, onClose }: {
  active: SidebarScreen;
  onSelect: (s: SidebarScreen) => void;
  visible: boolean;
  onClose: () => void;
}) => {
  const { logout, roles, permissions, userName, appUserRole } = useAuth();
  const isAdmin = roles.includes('admin');
  const menu = isAdmin ? buildAdminMenu(permissions, appUserRole) : buildUserMenu(permissions);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.mobileDrawer}>

          {/* Header mejorado */}
          <View style={styles.mobileDrawerHeader}>
            <Image
              source={require('../assets/images/logo_proyecto_Humberto.jpg')}
              style={styles.mobileDrawerLogo}
            />
            <View style={{ flex: 1 }}>
              <Text style={styles.mobileDrawerBrand}>Pollos Hermanos</Text>
              <Text style={styles.mobileDrawerUser}>{userName ?? 'Usuario'}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.mobileDrawerClose} activeOpacity={0.7}>
              <MaterialCommunityIcons name="close" size={20} color={COLOR.inkOnBrand} />
            </TouchableOpacity>
          </View>

          {/* Menú */}
          <ScrollView style={{ flex: 1, paddingTop: SPACE.s3 }} showsVerticalScrollIndicator={false}>
            {menu.map(item => {
              const isActive = active === item.key;
              return (
                <TouchableOpacity
                  key={item.key}
                  style={[styles.mobileDrawerItem, isActive && styles.mobileDrawerItemActive]}
                  onPress={() => { onSelect(item.key); onClose(); }}
                  activeOpacity={0.7}
                >
                  <View style={[styles.mobileDrawerIconWrap, isActive && styles.mobileDrawerIconWrapActive]}>
                    <MaterialCommunityIcons
                      name={item.icon}
                      size={20}
                      color={isActive ? COLOR.inkOnBrand : COLOR.ink2}
                    />
                  </View>
                  <Text style={[styles.mobileDrawerLabel, isActive && styles.mobileDrawerLabelActive]}>
                    {item.label}
                  </Text>
                  {isActive && (
                    <MaterialCommunityIcons name="chevron-right" size={16} color={COLOR.brandDark} />
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Logout */}
          <TouchableOpacity style={styles.mobileDrawerLogout} onPress={logout} activeOpacity={0.7}>
            <MaterialCommunityIcons name="logout-variant" size={20} color={COLOR.expense} />
            <Text style={styles.mobileDrawerLogoutText}>Cerrar sesión</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity style={styles.overlayBg} onPress={onClose} activeOpacity={1} />
      </View>
    </Modal>
  );
};

// ─── Sidebar público ──────────────────────────────────────────────────────────

interface Props {
  active: SidebarScreen;
  onSelect: (screen: SidebarScreen) => void;
  visible: boolean;
  onClose: () => void;
}

const Sidebar: React.FC<Props> = ({ active, onSelect, visible, onClose }) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= BREAKPOINT.tablet;

  if (isDesktop) {
    return <SidebarDesktop active={active} onSelect={onSelect} />;
  }

  return (
    <SidebarMobile
      active={active}
      onSelect={onSelect}
      visible={visible}
      onClose={onClose}
    />
  );
};

// ─── Estilos ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  overlay:   { flex: 1, flexDirection: 'row' },
  overlayBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },

  // ── Mobile drawer rediseñado ──────────────────────────────────────────────
  mobileDrawer: {
    width: 280,
    backgroundColor: COLOR.surface,
    flexDirection: 'column',
    borderTopRightRadius: RADIUS.r4,
    borderBottomRightRadius: RADIUS.r4,
    overflow: 'hidden',
    ...SHADOW.lg,
  },
  mobileDrawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.s3,
    padding: SPACE.s4,
    paddingTop: SPACE.s5,
    backgroundColor: COLOR.brand,
  },
  mobileDrawerLogo: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.full,
    borderWidth: 2,
    borderColor: COLOR.brandDeep,
  },
  mobileDrawerBrand: {
    fontSize: FONT_SIZE.label,
    fontWeight: FONT_WEIGHT.bold as any,
    color: COLOR.ink,
  },
  mobileDrawerUser: {
    fontSize: FONT_SIZE.caption,
    color: COLOR.inkOnBrand,
    marginTop: 2,
    fontWeight: FONT_WEIGHT.medium as any,
  },
  mobileDrawerClose: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.full,
    backgroundColor: 'rgba(0,0,0,0.15)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  mobileDrawerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.s3,
    marginHorizontal: SPACE.s3,
    marginBottom: SPACE.s1,
    paddingHorizontal: SPACE.s3,
    paddingVertical: SPACE.s3,
    borderRadius: RADIUS.r2,
  },
  mobileDrawerItemActive: {
    backgroundColor: COLOR.brandTint,
  },
  mobileDrawerIconWrap: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.r2,
    backgroundColor: COLOR.bg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  mobileDrawerIconWrapActive: {
    backgroundColor: COLOR.brand,
  },
  mobileDrawerLabel: {
    flex: 1,
    fontSize: FONT_SIZE.body,
    fontWeight: FONT_WEIGHT.medium as any,
    color: COLOR.ink2,
  },
  mobileDrawerLabelActive: {
    color: COLOR.ink,
    fontWeight: FONT_WEIGHT.bold as any,
  },
  mobileDrawerLogout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.s3,
    padding: SPACE.s4,
    borderTopWidth: 1,
    borderTopColor: COLOR.border,
    marginTop: SPACE.s2,
  },
  mobileDrawerLogoutText: {
    fontSize: FONT_SIZE.body,
    fontWeight: FONT_WEIGHT.semibold as any,
    color: COLOR.expense,
  },

  sidebar: {
    backgroundColor: COLOR.surface,
    borderRightWidth: 1,
    borderRightColor: COLOR.border,
    flexDirection: 'column',
    overflow: 'hidden',
    ...SHADOW.md,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACE.s3,
    paddingVertical: SPACE.s4,
    minHeight: 72,
    backgroundColor: COLOR.brand,
    borderBottomWidth: 1,
    borderBottomColor: COLOR.brandDark,
    gap: SPACE.s2,
    position: 'relative',
  },
  logo: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.full,
    borderWidth: 2,
    borderColor: COLOR.brandDeep,
    flexShrink: 0,
  },
  brandText: { flex: 1, overflow: 'hidden' },
  brandName: {
    fontSize: FONT_SIZE.label,
    fontWeight: FONT_WEIGHT.bold as any,
    color: COLOR.ink,
  },
  brandSub: {
    fontSize: FONT_SIZE.caption,
    color: COLOR.ink2,
    marginTop: 1,
  },

  // Pin toggle cuando colapsado
  togglePin: {
    position: 'absolute',
    right: 6,
    top: '50%' as any,
    width: 26,
    height: 26,
    borderRadius: RADIUS.full,
    backgroundColor: COLOR.brandTint2,
    borderWidth: 1,
    borderColor: COLOR.brandDark,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
    ...SHADOW.sm,
  },

  // Menú
  menuScroll: { flex: 1, paddingTop: SPACE.s2 },

  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACE.s4,
    paddingVertical: SPACE.s3,
    marginHorizontal: SPACE.s2,
    borderRadius: RADIUS.r2,
    marginBottom: 2,
    gap: SPACE.s3,
    position: 'relative',
  },
  menuItemCollapsed: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACE.s3,
    marginHorizontal: SPACE.s2,
    borderRadius: RADIUS.r2,
    marginBottom: 2,
    position: 'relative',
  },
  menuItemActive:  { backgroundColor: COLOR.brandTint },
  menuLabel: {
    fontSize: FONT_SIZE.body,
    fontWeight: FONT_WEIGHT.medium as any,
    color: COLOR.ink2,
    flex: 1,
  },
  menuLabelActive: {
    color: COLOR.ink,
    fontWeight: FONT_WEIGHT.semibold as any,
  },
  activeBar: {
    position: 'absolute',
    left: 0,
    top: 8,
    bottom: 8,
    width: 3,
    backgroundColor: COLOR.brand,
    borderRadius: RADIUS.full,
  },

  // Logout
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.s2,
    padding: SPACE.s4,
    borderTopWidth: 1,
    borderTopColor: COLOR.border,
  },
  logoutBtnCollapsed: {
    justifyContent: 'center',
    paddingHorizontal: SPACE.s2,
  },
  logoutLabel: {
    fontSize: FONT_SIZE.label,
    fontWeight: FONT_WEIGHT.semibold as any,
    color: COLOR.expense,
  },
});

export default Sidebar;
