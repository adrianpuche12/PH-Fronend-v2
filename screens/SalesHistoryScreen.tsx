import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  ActivityIndicator, useWindowDimensions, RefreshControl, Modal, Image,
} from 'react-native';
import { TextInput, IconButton, Button } from 'react-native-paper';
import { ImageService } from '../utils/ImageService';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { COLOR, SPACE, RADIUS, FONT_SIZE, FONT_WEIGHT, SHADOW } from '../theme';
import { formatHnl, formatDate, formatTime } from '../utils/format';
import axios from 'axios';
import { REACT_APP_API_URL } from '../config';
import { useStore } from '../context/StoreContext';
import { useAuth } from '../context/AuthContext';
import DateRangePicker from '../components/DateRangePicker';
import StoreDropdown from '../components/StoreDropdown';

// ─── Tipos ────────────────────────────────────────────────────────────────────

interface ShiftRecord {
  id: number;
  code: string;
  username: string;
  status: string;
  storeId: number;
  storeName: string;
  openedAt: string;
  closedAt: string | null;
  openingCashAmount: number | null;
  totalCashSales: number | null;
  totalCardSales: number | null;
  totalShiftExpenses: number | null;
  declaredCashAmount: number | null;
  cashDifference: number | null;
  notes: string | null;
  imageUri?: string | null;
}

interface ProductSummaryItem {
  productId: number;
  productName: string;
  quantity: number;
  subtotal: number;
}

interface ShiftSummary {
  date: string;
  storeId: number;
  storeName: string;
  totalSales: number;
  totalSubtotal: number;
  totalIsv: number;
  totalAmount: number;
  productSummary: ProductSummaryItem[];
}


// ─── SalesHistoryScreen ───────────────────────────────────────────────────────

interface Props {
  /** Si se pasa, filtra los turnos por ese username y oculta el selector de local. */
  usernameFilter?: string;
}

export default function SalesHistoryScreen({ usernameFilter }: Props) {
  const API = REACT_APP_API_URL;
  const { stores, selectedStore, setSelectedStore } = useStore();
  const { accessToken } = useAuth();

  const [shifts, setShifts]           = useState<ShiftRecord[]>([]);
  const PAGE_SIZE = 20;

  const [loading, setLoading]         = useState(false);
  const [refreshing, setRefreshing]   = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore]         = useState(true);
  const [page, setPage]               = useState(0);
  const [dateFrom, setDateFrom]       = useState('');
  const [dateTo, setDateTo]           = useState('');
  const [expanded, setExpanded]       = useState<Record<number, boolean>>({});
  const [summaries, setSummaries]     = useState<Record<number, ShiftSummary>>({});
  const [loadingSum, setLoadingSum]   = useState<Record<number, boolean>>({});
  const [error, setError]             = useState('');
  const [viewingImage, setViewingImage] = useState<string | null>(null);

  // ── Modal editar cierre ──────────────────────────────────────────────────
  const [editingShift, setEditingShift]   = useState<ShiftRecord | null>(null);
  const [editForm, setEditForm]           = useState<Record<string, string>>({});
  const [editSaving, setEditSaving]       = useState(false);
  const [editError, setEditError]         = useState('');
  const [editImage, setEditImage]         = useState<{uri: string; name: string; type: string} | null>(null);

  // ── Modal eliminar cierre ─────────────────────────────────────────────────
  const [deletingShift, setDeletingShift]   = useState<ShiftRecord | null>(null);
  const [deleteInProgress, setDeleteInProgress] = useState(false);

  const handleDeleteShift = async () => {
    if (!deletingShift) return;
    setDeleteInProgress(true);
    try {
      await axios.delete(`${REACT_APP_API_URL}/api/v2/shifts/${deletingShift.id}`);
      setDeletingShift(null);
      loadShifts();
    } catch {
      // error silencioso — el turno sigue en lista si falla
    } finally {
      setDeleteInProgress(false);
    }
  };

  const openEdit = (shift: ShiftRecord) => {
    const toLocal = (iso: string | null) => {
      if (!iso) return '';
      return iso.replace('T', ' ').substring(0, 16);
    };
    setEditForm({
      username:            shift.username ?? '',
      openedAt:            toLocal(shift.openedAt),
      closedAt:            toLocal(shift.closedAt),
      openingCashAmount:   shift.openingCashAmount?.toString() ?? '',
      totalCashSales:      shift.totalCashSales?.toString() ?? '',
      totalCardSales:      shift.totalCardSales?.toString() ?? '',
      totalShiftExpenses:  shift.totalShiftExpenses?.toString() ?? '',
      declaredCashAmount:  shift.declaredCashAmount?.toString() ?? '',
      notes:               shift.notes ?? '',
    });
    setEditError('');
    setEditImage(null);
    setEditingShift(shift);
  };

  const handleEditSave = async () => {
    if (!editingShift) return;
    setEditSaving(true);
    setEditError('');
    const parseNum = (v: string) => v.trim() === '' ? null : parseFloat(v.replace(',', '.'));
    const parseDate = (v: string) => v.trim() === '' ? null : v.trim().replace(' ', 'T');
    try {
      let imageUri: string | null = editingShift.imageUri ?? null;
      if (editImage) {
        const uploadResult = await ImageService.uploadImage(
          editImage.uri, ImageService.generateFileName('CIERRE'), 'comprobantes', accessToken
        );
        if (!uploadResult.success) {
          setEditError('No se pudo subir el comprobante.');
          return;
        }
        imageUri = uploadResult.imageUri ?? null;
      }
      const payload: Record<string, unknown> = {
        username:           editForm.username.trim() || null,
        openedAt:           parseDate(editForm.openedAt),
        closedAt:           parseDate(editForm.closedAt),
        openingCashAmount:  parseNum(editForm.openingCashAmount),
        totalCashSales:     parseNum(editForm.totalCashSales),
        totalCardSales:     parseNum(editForm.totalCardSales),
        totalShiftExpenses: parseNum(editForm.totalShiftExpenses),
        declaredCashAmount: parseNum(editForm.declaredCashAmount),
        notes:              editForm.notes.trim() || null,
        imageUri,
      };
      await axios.put(`${API}/api/v2/shifts/${editingShift.id}/edit`, payload);
      setEditingShift(null);
      setSummaries(prev => { const next = { ...prev }; delete next[editingShift.id]; return next; });
      loadShifts();
    } catch (e: any) {
      setEditError(e.response?.data?.error || 'No se pudo guardar los cambios.');
    } finally { setEditSaving(false); }
  };

  // ── Cargar turnos del local (primera página) ─────────────────────────────

  const buildShiftsUrl = (storeId: number, pageNum: number) => {
    if (usernameFilter) {
      return `${API}/api/v2/shifts?username=${encodeURIComponent(usernameFilter)}&page=${pageNum}&size=${PAGE_SIZE}`;
    }
    let url = `${API}/api/v2/stores/${storeId}/shifts?page=${pageNum}&size=${PAGE_SIZE}`;
    if (dateFrom) url += `&from=${dateFrom}`;
    if (dateTo)   url += `&to=${dateTo}`;
    return url;
  };

  const loadShifts = useCallback(async () => {
    if (!usernameFilter && !selectedStore) return;
    setLoading(true);
    setError('');
    try {
      const res = await axios.get<ShiftRecord[]>(buildShiftsUrl(selectedStore?.id ?? 0, 0));
      setShifts(res.data);
      setPage(0);
      setHasMore(res.data.length === PAGE_SIZE);
      setExpanded({});
      setSummaries({});
    } catch (err: any) {
      console.error('[SalesHistory] loadShifts error — url:', buildShiftsUrl(selectedStore?.id ?? 0, 0), '| status:', err?.response?.status, '| code:', err?.code, '| msg:', err?.message, '| data:', err?.response?.data);
      const code = err?.response?.status;
      setError(code ? `No se pudo cargar el historial de turnos (error ${code}).` : 'No se pudo cargar el historial de turnos.');
    } finally { setLoading(false); }
  }, [selectedStore, usernameFilter, dateFrom, dateTo]);

  // ── Cargar más turnos ─────────────────────────────────────────────────────

  const loadMore = async () => {
    if ((!usernameFilter && !selectedStore) || loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const nextPage = page + 1;
      const res = await axios.get<ShiftRecord[]>(buildShiftsUrl(selectedStore?.id ?? 0, nextPage));
      setShifts(prev => [...prev, ...res.data]);
      setPage(nextPage);
      setHasMore(res.data.length === PAGE_SIZE);
    } catch { /* silencioso */ }
    finally { setLoadingMore(false); }
  };

  useEffect(() => { loadShifts(); }, [loadShifts]);

  const onRefresh = async () => { setRefreshing(true); await loadShifts(); setRefreshing(false); };

  // ── Expandir turno y cargar resumen ──────────────────────────────────────

  const toggleShift = async (shift: ShiftRecord) => {
    const isOpen = expanded[shift.id];
    setExpanded(prev => ({ ...prev, [shift.id]: !isOpen }));

    if (!isOpen && !summaries[shift.id]) {
      setLoadingSum(prev => ({ ...prev, [shift.id]: true }));
      try {
        const res = await axios.get<ShiftSummary>(
          `${API}/api/v2/shifts/${shift.id}/summary`
        );
        setSummaries(prev => ({ ...prev, [shift.id]: res.data }));
      } catch { /* resumen no disponible */ }
      finally { setLoadingSum(prev => ({ ...prev, [shift.id]: false })); }
    }
  };

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <View style={styles.root}>

      {/* ── Header ── */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>
          {usernameFilter ? 'Mis ventas' : 'Historial de ventas'}
        </Text>
        {/* Selector de local — solo visible para admin (sin filtro de usuario) */}
        {!usernameFilter && (
          <StoreDropdown
            stores={stores}
            selectedId={selectedStore?.id ?? null}
            onSelect={(id) => {
              const s = stores.find(s => s.id === id);
              if (s) setSelectedStore(s);
            }}
          />
        )}
      </View>

      {/* Filtro de fechas — solo admin */}
      {!usernameFilter && (
        <View style={styles.dateFilterRow}>
          <DateRangePicker
            from={dateFrom}
            to={dateTo}
            onChange={(f, t) => { setDateFrom(f); setDateTo(t); }}
            label="Filtrar por fechas"
          />
        </View>
      )}

      {/* ── Contenido ── */}
      {loading ? (
        <ActivityIndicator size="large" color={COLOR.brand} style={{ marginTop: 40 }} />
      ) : error ? (
        <Text style={styles.error}>{error}</Text>
      ) : shifts.length === 0 ? (
        <View style={styles.empty}>
          <MaterialCommunityIcons name="receipt" size={40} color={COLOR.inkDisabled} />
          <Text style={styles.emptyText}>
            {usernameFilter ? 'No tenés ventas registradas todavía.' : 'No hay turnos registrados para este local.'}
          </Text>
        </View>
      ) : (
        <ScrollView
            contentContainerStyle={styles.list}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLOR.brand} />}
          >
          {shifts.map(shift => {
            const isOpen    = expanded[shift.id];
            const summary   = summaries[shift.id];
            const isLoading = loadingSum[shift.id];
            const isClosed  = shift.status === 'CLOSED';

            return (
              <View key={shift.id} style={styles.shiftCard}>

                {/* ── Fila principal del turno ── */}
                <TouchableOpacity style={styles.shiftRow} onPress={() => toggleShift(shift)}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.shiftCodeRow}>
                      <Text style={styles.shiftCode}>{shift.code}</Text>
                      <View style={[styles.statusBadge, isClosed ? styles.statusClosed : styles.statusOpen]}>
                        <Text style={styles.statusText}>{isClosed ? 'Cerrado' : 'Abierto'}</Text>
                      </View>
                      {/* Efectivo contado — visible en cierres */}
                      {isClosed && shift.declaredCashAmount != null && (
                        <View style={[styles.diffBadge, { backgroundColor: COLOR.income + '20', borderColor: COLOR.income }]}>
                          <MaterialCommunityIcons name="cash" size={12} color={COLOR.income} />
                          <Text style={[styles.diffBadgeText, { color: COLOR.income }]}>{formatHnl(shift.declaredCashAmount)}</Text>
                        </View>
                      )}
                      {/* Badge de diferencia de caja — solo en turnos cerrados con reconciliación */}
                      {isClosed && shift.cashDifference != null && (() => {
                        const diff = shift.cashDifference;
                        const isOk = Math.abs(diff) < 0.01;
                        const isSurplus = diff > 0;
                        const badgeColor = isOk ? COLOR.income : isSurplus ? COLOR.info : COLOR.expense;
                        const badgeIcon  = isOk ? 'check-circle' : isSurplus ? 'arrow-up-circle' : 'alert-circle';
                        const badgeText  = isOk ? 'Cuadrada' : isSurplus ? `+${formatHnl(diff)}` : formatHnl(diff);
                        return (
                          <View style={[styles.diffBadge, { backgroundColor: badgeColor + '20', borderColor: badgeColor }]}>
                            <MaterialCommunityIcons name={badgeIcon} size={12} color={badgeColor} />
                            <Text style={[styles.diffBadgeText, { color: badgeColor }]}>{badgeText}</Text>
                          </View>
                        );
                      })()}
                    </View>
                    <Text style={styles.shiftMeta}>
                      {formatDate(shift.openedAt)}  ·  {formatTime(shift.openedAt)}
                      {shift.closedAt ? ` — ${formatTime(shift.closedAt)}` : ''}
                      {' · '}{shift.username}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    {isClosed && shift.imageUri && (
                      <TouchableOpacity onPress={() => setViewingImage(shift.imageUri!)} activeOpacity={0.8}>
                        <Image source={{ uri: shift.imageUri }} style={{ width: 32, height: 32, borderRadius: 4, borderWidth: 1, borderColor: COLOR.border }} />
                      </TouchableOpacity>
                    )}
                    {!usernameFilter && isClosed && (
                      <>
                        <IconButton icon="pencil" size={16} iconColor={COLOR.info} style={{ margin: 0 }}
                          onPress={() => openEdit(shift)} />
                        <IconButton icon="delete" size={16} iconColor={COLOR.expense} style={{ margin: 0 }}
                          onPress={() => setDeletingShift(shift)} />
                      </>
                    )}
                    <MaterialCommunityIcons name={isOpen ? 'chevron-up' : 'chevron-down'} size={18} color={COLOR.inkMute} />
                  </View>
                </TouchableOpacity>

                {/* ── Detalle expandible ── */}
                {isOpen && (
                  <View style={styles.detail}>
                    {isLoading ? (
                      <ActivityIndicator color={COLOR.brand} style={{ margin: 12 }} />
                    ) : (
                      <>
                        {summary && summary.totalSales > 0 ? (
                          <>
                            {/* Tabla de productos */}
                            <View style={styles.detailHeader}>
                              <Text style={[styles.detailCol, styles.detailColName]}>Producto</Text>
                              <Text style={[styles.detailCol, { width: 44, textAlign: 'center' }]}>Cant.</Text>
                              <Text style={[styles.detailCol, { width: 88, textAlign: 'right' }]}>Subtotal</Text>
                            </View>
                            {summary.productSummary.map((p, i) => (
                              <View key={i} style={styles.detailRow}>
                                <Text style={[styles.detailCell, styles.detailColName]} numberOfLines={1}>{p.productName}</Text>
                                <Text style={[styles.detailCell, { width: 44, textAlign: 'center' }]}>{p.quantity}</Text>
                                <Text style={[styles.detailCell, { width: 88, textAlign: 'right' }]}>{formatHnl(p.subtotal)}</Text>
                              </View>
                            ))}

                            {/* Totales */}
                            <View style={styles.detailTotals}>
                              <View style={styles.totalLine}>
                                <Text style={styles.totalLabel}>{summary.totalSales} venta{summary.totalSales !== 1 ? 's' : ''}</Text>
                                <Text style={styles.totalLabel}>Subtotal: {formatHnl(summary.totalSubtotal)}</Text>
                              </View>
                              <View style={[styles.totalLine, styles.totalFinal]}>
                                <Text style={styles.totalFinalLabel}>TOTAL</Text>
                                <Text style={styles.totalFinalAmount}>{formatHnl(summary.totalAmount)}</Text>
                              </View>
                            </View>
                          </>
                        ) : (
                          <Text style={styles.noSalesText}>
                            {summary ? 'Turno sin ventas registradas.' : 'No se pudo cargar el resumen.'}
                          </Text>
                        )}

                        {/* Reconciliación de caja — visible para cualquier turno cerrado con datos */}
                        {isClosed && shift.declaredCashAmount != null && (
                          <View style={styles.recBox}>
                            <Text style={styles.recTitle}>Reconciliación de caja</Text>
                            <View style={styles.recLine}>
                              <Text style={styles.recLabelHist}>Fondo inicial</Text>
                              <Text style={styles.recValueHist}>{formatHnl(shift.openingCashAmount ?? 0)}</Text>
                            </View>
                            <View style={styles.recLine}>
                              <Text style={styles.recLabelHist}>Ventas efectivo</Text>
                              <Text style={styles.recValueHist}>{formatHnl(shift.totalCashSales ?? 0)}</Text>
                            </View>
                            {(shift.totalShiftExpenses ?? 0) > 0 && (
                              <View style={styles.recLine}>
                                <Text style={[styles.recLabelHist, { color: COLOR.expense }]}>Egresos del turno</Text>
                                <Text style={[styles.recValueHist, { color: COLOR.expense }]}>− {formatHnl(shift.totalShiftExpenses ?? 0)}</Text>
                              </View>
                            )}
                            <View style={[styles.recLine, { borderTopWidth: 1, borderTopColor: COLOR.border, paddingTop: SPACE.s1 }]}>
                              <Text style={[styles.recLabelHist, { fontWeight: FONT_WEIGHT.bold as any }]}>Total esperado</Text>
                              <Text style={[styles.recValueHist, { fontWeight: FONT_WEIGHT.bold as any }]}>
                                {formatHnl((shift.totalCashSales ?? 0) - (shift.totalShiftExpenses ?? 0))}
                              </Text>
                            </View>
                            <View style={styles.recLine}>
                              <Text style={styles.recLabelHist}>Efectivo contado</Text>
                              <Text style={styles.recValueHist}>{formatHnl(shift.declaredCashAmount)}</Text>
                            </View>
                            {(shift.totalCardSales ?? 0) > 0 && (
                              <View style={styles.recLine}>
                                <Text style={[styles.recLabelHist, { color: COLOR.info }]}>Tarjeta</Text>
                                <Text style={[styles.recValueHist, { color: COLOR.info }]}>{formatHnl(shift.totalCardSales ?? 0)}</Text>
                              </View>
                            )}
                            {(() => {
                              const diff = shift.cashDifference ?? 0;
                              const isOk = Math.abs(diff) < 0.01;
                              const c = isOk ? COLOR.income : diff > 0 ? COLOR.info : COLOR.expense;
                              return (
                                <View style={[styles.recLine, { borderTopWidth: 1, borderTopColor: COLOR.border, marginTop: SPACE.s1, paddingTop: SPACE.s1 }]}>
                                  <Text style={[styles.recLabelHist, { color: c, fontWeight: FONT_WEIGHT.bold as any }]}>
                                    {isOk ? 'Caja cuadrada' : diff > 0 ? 'Sobrante' : 'Faltante'}
                                  </Text>
                                  <Text style={[styles.recValueHist, { color: c, fontWeight: FONT_WEIGHT.bold as any }]}>
                                    {isOk ? '—' : `${diff > 0 ? '+' : ''}${formatHnl(diff)}`}
                                  </Text>
                                </View>
                              );
                            })()}
                          </View>
                        )}
                      </>
                    )}
                  </View>
                )}
              </View>
            );
          })}

          {/* ── Cargar más ── */}
          {hasMore && (
            <TouchableOpacity
              style={styles.loadMoreBtn}
              onPress={loadMore}
              disabled={loadingMore}
            >
              {loadingMore
                ? <ActivityIndicator size="small" color={COLOR.brand} />
                : <Text style={styles.loadMoreText}>Cargar más turnos</Text>
              }
            </TouchableOpacity>
          )}
          {!hasMore && shifts.length > 0 && (
            <Text style={styles.noMoreText}>— Fin del historial —</Text>
          )}
        </ScrollView>
      )}

      {/* ── Modal ver comprobante ── */}
      <Modal visible={!!viewingImage} transparent animationType="fade" onRequestClose={() => setViewingImage(null)}>
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: 'center', alignItems: 'center' }}
          onPress={() => setViewingImage(null)}
          activeOpacity={1}
        >
          {viewingImage && (
            <Image source={{ uri: viewingImage }} style={{ width: '90%', height: '70%', resizeMode: 'contain' }} />
          )}
        </TouchableOpacity>
      </Modal>

      {/* ── Modal editar cierre ── */}
      <Modal visible={!!editingShift} transparent animationType="fade" onRequestClose={() => setEditingShift(null)}>
        <View style={styles.editOverlay}>
          <View style={styles.editModal}>
            <Text style={styles.editTitle}>Editar cierre</Text>
            <Text style={styles.editCode}>{editingShift?.code}</Text>
            <ScrollView style={{ maxHeight: 480 }} keyboardShouldPersistTaps="handled">

              <TextInput label="Usuario" value={editForm.username ?? ''}
                onChangeText={v => setEditForm(p => ({ ...p, username: v }))}
                mode="outlined" style={styles.editInput} autoCapitalize="none"
                activeOutlineColor={COLOR.brand} />

              <TextInput label="Apertura (YYYY-MM-DD HH:mm)" value={editForm.openedAt ?? ''}
                onChangeText={v => setEditForm(p => ({ ...p, openedAt: v }))}
                mode="outlined" style={styles.editInput} autoCapitalize="none"
                activeOutlineColor={COLOR.brand} />

              <TextInput label="Cierre (YYYY-MM-DD HH:mm)" value={editForm.closedAt ?? ''}
                onChangeText={v => setEditForm(p => ({ ...p, closedAt: v }))}
                mode="outlined" style={styles.editInput} autoCapitalize="none"
                activeOutlineColor={COLOR.brand} />

              <TextInput label="Fondo inicial" value={editForm.openingCashAmount ?? ''}
                onChangeText={v => setEditForm(p => ({ ...p, openingCashAmount: v }))}
                mode="outlined" style={styles.editInput} keyboardType="decimal-pad"
                activeOutlineColor={COLOR.brand} />

              <TextInput label="Ventas efectivo" value={editForm.totalCashSales ?? ''}
                onChangeText={v => setEditForm(p => ({ ...p, totalCashSales: v }))}
                mode="outlined" style={styles.editInput} keyboardType="decimal-pad"
                activeOutlineColor={COLOR.brand} />

              <TextInput label="Ventas tarjeta" value={editForm.totalCardSales ?? ''}
                onChangeText={v => setEditForm(p => ({ ...p, totalCardSales: v }))}
                mode="outlined" style={styles.editInput} keyboardType="decimal-pad"
                activeOutlineColor={COLOR.brand} />

              <TextInput label="Egresos del turno" value={editForm.totalShiftExpenses ?? ''}
                onChangeText={v => setEditForm(p => ({ ...p, totalShiftExpenses: v }))}
                mode="outlined" style={styles.editInput} keyboardType="decimal-pad"
                activeOutlineColor={COLOR.brand} />

              <TextInput label="Efectivo contado" value={editForm.declaredCashAmount ?? ''}
                onChangeText={v => setEditForm(p => ({ ...p, declaredCashAmount: v }))}
                mode="outlined" style={styles.editInput} keyboardType="decimal-pad"
                activeOutlineColor={COLOR.brand} />

              <TextInput label="Notas" value={editForm.notes ?? ''}
                onChangeText={v => setEditForm(p => ({ ...p, notes: v }))}
                mode="outlined" style={styles.editInput} multiline numberOfLines={3}
                activeOutlineColor={COLOR.brand} />

              <View style={{ marginTop: SPACE.s2, marginBottom: SPACE.s1 }}>
                <Text style={{ fontSize: 13, color: COLOR.ink2, marginBottom: 6 }}>Comprobante (opcional)</Text>
                {editImage ? (
                  <View style={{ alignItems: 'center', gap: 8 }}>
                    <Image source={{ uri: editImage.uri }} style={{ width: 120, height: 120, borderRadius: 8, borderWidth: 1, borderColor: COLOR.border }} />
                    <Button mode="outlined" onPress={() => setEditImage(null)} textColor={COLOR.expense}>Quitar imagen</Button>
                  </View>
                ) : editingShift?.imageUri ? (
                  <View style={{ alignItems: 'center', gap: 8 }}>
                    <Image source={{ uri: editingShift.imageUri }} style={{ width: 120, height: 120, borderRadius: 8, borderWidth: 1, borderColor: COLOR.border }} />
                    <Button mode="outlined" icon="camera" onPress={async () => {
                      const result = await ImageService.selectImage();
                      if (!result.canceled && result.assets?.[0]) {
                        const a = result.assets[0];
                        setEditImage({ uri: a.uri, name: a.name || ImageService.generateFileName('CIERRE'), type: a.mimeType || 'image/jpeg' });
                      }
                    }}>Cambiar comprobante</Button>
                  </View>
                ) : (
                  <Button mode="outlined" icon="camera" onPress={async () => {
                    const result = await ImageService.selectImage();
                    if (!result.canceled && result.assets?.[0]) {
                      const a = result.assets[0];
                      setEditImage({ uri: a.uri, name: a.name || ImageService.generateFileName('CIERRE'), type: a.mimeType || 'image/jpeg' });
                    }
                  }}>Seleccionar comprobante</Button>
                )}
              </View>

              {!!editError && (
                <View style={styles.editErrorBanner}>
                  <MaterialCommunityIcons name="alert-circle-outline" size={16} color={COLOR.expense} />
                  <Text style={styles.editErrorText}>{editError}</Text>
                </View>
              )}
            </ScrollView>

            <View style={styles.editActions}>
              <TouchableOpacity style={styles.editCancelBtn} onPress={() => setEditingShift(null)} disabled={editSaving}>
                <Text style={styles.editCancelText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.editSaveBtn} onPress={handleEditSave} disabled={editSaving}>
                {editSaving
                  ? <ActivityIndicator size="small" color={COLOR.ink} />
                  : <Text style={styles.editSaveText}>Guardar</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Modal eliminar cierre ── */}
      <Modal visible={!!deletingShift} transparent animationType="fade">
        <View style={styles.editOverlay}>
          <View style={[styles.editModal, { gap: 16 }]}>
            <MaterialCommunityIcons name="alert-circle" size={40} color={COLOR.expense} style={{ alignSelf: 'center' }} />
            <Text style={[styles.editTitle, { textAlign: 'center' }]}>Eliminar historial de ventas</Text>
            <Text style={[styles.editCode, { textAlign: 'center' }]}>{deletingShift?.code}</Text>
            <Text style={{ color: COLOR.ink, textAlign: 'center', lineHeight: 22 }}>
              Esta acción eliminará permanentemente el turno, todas las ventas registradas y el cierre de caja asociado.{'\n\n'}
              <Text style={{ fontWeight: 'bold', color: COLOR.expense }}>Esta operación no se puede deshacer.</Text>
            </Text>
            <View style={styles.editActions}>
              <TouchableOpacity style={styles.editCancelBtn} onPress={() => setDeletingShift(null)} disabled={deleteInProgress}>
                <Text style={styles.editCancelText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.editSaveBtn, { backgroundColor: COLOR.expense }]}
                onPress={handleDeleteShift}
                disabled={deleteInProgress}>
                {deleteInProgress
                  ? <ActivityIndicator size="small" color="#fff" />
                  : <Text style={[styles.editSaveText, { color: '#fff' }]}>Eliminar</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

    </View>
  );
}

// ─── Estilos ─────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root:           { flex: 1, backgroundColor: COLOR.bg },

  header:         { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: SPACE.s3, padding: SPACE.s4, backgroundColor: COLOR.surface, borderBottomWidth: 1, borderBottomColor: COLOR.border },
  headerTitle:    { fontSize: FONT_SIZE.h1, fontWeight: FONT_WEIGHT.bold as any, color: COLOR.ink, flex: 1 },
  storeChips:     { flexShrink: 1 },
  chip:           { paddingHorizontal: SPACE.s4, paddingVertical: 7, borderRadius: RADIUS.full, backgroundColor: COLOR.bg, borderWidth: 1, borderColor: COLOR.border },
  chipActive:     { backgroundColor: COLOR.brand, borderColor: COLOR.brandDark },
  chipText:       { fontSize: FONT_SIZE.label, fontWeight: FONT_WEIGHT.semibold as any, color: COLOR.ink2 },
  chipTextActive: { color: COLOR.ink, fontWeight: FONT_WEIGHT.bold as any },

  dateFilterRow:  { paddingHorizontal: SPACE.s4, paddingVertical: SPACE.s2, backgroundColor: COLOR.surface, borderBottomWidth: 1, borderBottomColor: COLOR.border },

  empty:          { flex: 1, justifyContent: 'center', alignItems: 'center', gap: SPACE.s2, padding: SPACE.s8 },
  emptyText:      { fontSize: FONT_SIZE.body, color: COLOR.inkMute, fontWeight: FONT_WEIGHT.semibold as any, textAlign: 'center' },
  error:          { textAlign: 'center', color: COLOR.expense, marginTop: 40, fontWeight: FONT_WEIGHT.semibold as any },

  list:           { padding: SPACE.s4, gap: SPACE.s2 },

  loadMoreBtn:    { margin: SPACE.s4, padding: SPACE.s3, borderRadius: RADIUS.r2, borderWidth: 1, borderColor: COLOR.border, alignItems: 'center', backgroundColor: COLOR.surface },
  loadMoreText:   { fontSize: FONT_SIZE.label, fontWeight: FONT_WEIGHT.semibold as any, color: COLOR.ink2 },
  noMoreText:     { textAlign: 'center', color: COLOR.inkDisabled, fontSize: FONT_SIZE.caption, padding: SPACE.s4 },

  shiftCard:      { backgroundColor: COLOR.surface, borderRadius: RADIUS.r3, borderWidth: 1, borderColor: COLOR.border, overflow: 'hidden', ...SHADOW.sm },
  shiftRow:       { flexDirection: 'row', alignItems: 'center', padding: SPACE.s4, gap: SPACE.s2 },
  shiftCodeRow:   { flexDirection: 'row', alignItems: 'center', gap: SPACE.s2, marginBottom: SPACE.s1 },
  shiftCode:      { fontSize: FONT_SIZE.label, fontWeight: FONT_WEIGHT.bold as any, color: COLOR.ink },
  shiftMeta:      { fontSize: FONT_SIZE.caption, color: COLOR.inkMute, fontWeight: FONT_WEIGHT.medium as any },

  statusBadge:    { borderRadius: RADIUS.r2, paddingHorizontal: SPACE.s2, paddingVertical: 3 },
  statusOpen:     { backgroundColor: COLOR.incomeTint },
  statusClosed:   { backgroundColor: COLOR.surface2 },
  statusText:     { fontSize: FONT_SIZE.caption, fontWeight: FONT_WEIGHT.bold as any, color: COLOR.ink2 },

  detail:         { borderTopWidth: 1, borderTopColor: COLOR.border, padding: SPACE.s4, backgroundColor: COLOR.bgAlt },

  detailHeader:   { flexDirection: 'row', paddingBottom: SPACE.s2, borderBottomWidth: 1, borderBottomColor: COLOR.border, marginBottom: SPACE.s1 },
  detailRow:      { flexDirection: 'row', paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: COLOR.border },
  detailCol:      { fontSize: FONT_SIZE.caption, fontWeight: FONT_WEIGHT.bold as any, color: COLOR.inkMute },
  detailCell:     { fontSize: FONT_SIZE.label, fontWeight: FONT_WEIGHT.medium as any, color: COLOR.ink },
  detailColName:  { flex: 1 },

  detailTotals:   { marginTop: SPACE.s2, gap: SPACE.s1 },
  totalLine:      { flexDirection: 'row', justifyContent: 'space-between' },
  totalFinal:     { borderTopWidth: 2, borderTopColor: COLOR.ink, paddingTop: SPACE.s2, marginTop: SPACE.s1 },
  totalLabel:     { fontSize: FONT_SIZE.label, fontWeight: FONT_WEIGHT.semibold as any, color: COLOR.inkMute },
  totalFinalLabel:{ fontSize: FONT_SIZE.body, fontWeight: FONT_WEIGHT.bold as any, color: COLOR.ink },
  totalFinalAmount:{ fontSize: FONT_SIZE.h2, fontWeight: FONT_WEIGHT.bold as any, color: COLOR.ink },

  noSalesText:    { fontSize: FONT_SIZE.label, color: COLOR.inkMute, fontWeight: FONT_WEIGHT.semibold as any, textAlign: 'center', padding: SPACE.s2 },

  // Badge diferencia en fila del turno
  diffBadge:      { flexDirection: 'row', alignItems: 'center', gap: 3, borderWidth: 1, borderRadius: RADIUS.r1, paddingHorizontal: 6, paddingVertical: 2 },
  diffBadgeText:  { fontSize: FONT_SIZE.caption - 1, fontWeight: FONT_WEIGHT.bold as any },

  // Reconciliación en detalle expandido
  recBox:         { marginTop: SPACE.s3, backgroundColor: COLOR.surface, borderRadius: RADIUS.r2, borderWidth: 1, borderColor: COLOR.border, padding: SPACE.s3, gap: SPACE.s1 },
  recTitle:       { fontSize: FONT_SIZE.label, fontWeight: FONT_WEIGHT.bold as any, color: COLOR.inkMute, marginBottom: SPACE.s1 },
  recLine:        { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  recLabelHist:   { fontSize: FONT_SIZE.label, color: COLOR.inkMute, fontWeight: FONT_WEIGHT.medium as any },
  recValueHist:   { fontSize: FONT_SIZE.label, color: COLOR.ink, fontWeight: FONT_WEIGHT.semibold as any },
  notesBox:       { marginTop: SPACE.s3, padding: SPACE.s3, backgroundColor: '#FFFBEB', borderRadius: RADIUS.r2, borderLeftWidth: 3, borderLeftColor: COLOR.brand },
  notesLabel:     { fontSize: FONT_SIZE.caption, fontWeight: FONT_WEIGHT.semibold as any, color: COLOR.ink2, textTransform: 'uppercase', letterSpacing: 0.5 } as any,
  notesText:      { fontSize: FONT_SIZE.body, color: COLOR.ink, lineHeight: 20 },

  // Modal editar cierre
  editOverlay:    { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: SPACE.s4 },
  editModal:      { backgroundColor: COLOR.surface, borderRadius: RADIUS.r3, width: '100%', maxWidth: 480, padding: SPACE.s4, gap: SPACE.s3 },
  editTitle:      { fontSize: FONT_SIZE.h2, fontWeight: FONT_WEIGHT.bold as any, color: COLOR.ink },
  editCode:       { fontSize: FONT_SIZE.caption, color: COLOR.inkMute, marginTop: -SPACE.s2 },
  editInput:      { marginBottom: SPACE.s2, backgroundColor: COLOR.surface },
  editErrorBanner:{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s2, backgroundColor: COLOR.expense + '18', borderRadius: RADIUS.r2, padding: SPACE.s3, marginTop: SPACE.s1 },
  editErrorText:  { flex: 1, fontSize: FONT_SIZE.label, color: COLOR.expense },
  editActions:    { flexDirection: 'row', gap: SPACE.s3, marginTop: SPACE.s2 },
  editCancelBtn:  { flex: 1, borderRadius: RADIUS.r3, borderWidth: 1, borderColor: COLOR.border, paddingVertical: SPACE.s3, alignItems: 'center' },
  editCancelText: { color: COLOR.ink2, fontWeight: FONT_WEIGHT.semibold as any },
  editSaveBtn:    { flex: 1, borderRadius: RADIUS.r3, backgroundColor: COLOR.brand, paddingVertical: SPACE.s3, alignItems: 'center' },
  editSaveText:   { color: COLOR.ink, fontWeight: FONT_WEIGHT.bold as any },
});
