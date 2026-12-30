/**
 * Home. Tech-only users get a dashboard. Customers (and dual-role users)
 * get the tech list with search and filters; dual-role users also see a status card.
 */
import ApplicationCard from '@/components/ApplicationCard';
import ArtistDashboard from '@/components/home/ArtistDashboard';
import { ArtistStatus, HomeHeader, PausedCard, StatusCard } from '@/components/home/HomeCards';
import TechCard from '@/components/home/TechCard';
import { CenterMessage, Chip, ui } from '@/components/ui';
import { LOCATION_OPTIONS, NAIL_TECH_DESIGNS, NAIL_TECH_TOOLS } from '@/constants/nailTechOptions';
import { Polished } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { byDateAsc, subscribeToAllBusy, subscribeToAppointments } from '@/lib/appointments';
import { Busy, HOUR, isUpcoming, openSlots } from '@/lib/booking';
import { REVIEWER_ID } from '@/lib/review';
import { isPaused, subscribeToTechs, Tech } from '@/lib/techs';
import { ithacaDay } from '@/lib/time';
import { useBlocks } from '@/lib/useBlocks';
import { useNow } from '@/lib/useNow';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

const SERVICE_OPTIONS = ['All', ...NAIL_TECH_TOOLS.slice(0, 5), ...NAIL_TECH_DESIGNS.slice(0, 4)];
const STYLE_OPTIONS = NAIL_TECH_DESIGNS.slice(0, 6);

export default function HomeScreen() {
  const { user, userProfile, isTech, isCustomer } = useAuth();
  const [allTechs, setTechs] = useState<Tech[]>([]);
  const blocked = useBlocks();
  const techs = useMemo(() => allTechs.filter((t) => !blocked?.includes(t.id)), [allTechs, blocked]);
  const [busy, setBusy] = useState<Busy[]>([]);
  const now = useNow();
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [location, setLocation] = useState('');
  const [service, setService] = useState('All');
  const [availableToday, setAvailableToday] = useState(false);
  const [status, setStatus] = useState<ArtistStatus>({ next: null, pendingCount: 0, confirmedCount: 0 });

  // Tech numbers: pending requests, upcoming confirmed, and the next appointment
  useEffect(() => {
    if (!user?.uid || !isTech) return;
    return subscribeToAppointments('tech', user.uid, (appts) => {
      const upcoming = appts.filter((a) => isUpcoming(a)).sort(byDateAsc);
      setStatus({
        next: upcoming[0] ? { clientName: upcoming[0].otherName, dateTime: upcoming[0].dateTime } : null,
        pendingCount: appts.filter((a) => a.status === 'pending').length,
        confirmedCount: upcoming.length,
      });
    });
  }, [user?.uid, isTech]);

  // Customers see every tech, filtered on the phone below
  useEffect(() => {
    if (!user || !isCustomer) return;
    return subscribeToTechs(
      user.uid === REVIEWER_ID,
      (list) => {
        setTechs(list);
        setLoading(false);
      },
      () => setLoading(false)
    );
  }, [user, isCustomer]);

  // Today's bookings, so "Available today" means there's really a time left
  useEffect(() => {
    if (!user || !isCustomer || user.uid === REVIEWER_ID) return; // reviewers can't read real artists' times
    return subscribeToAllBusy(new Date(Date.now() + 36 * HOUR), setBusy);
  }, [user, isCustomer]);

  const availableIds = useMemo(() => {
    const today = ithacaDay(now);
    return new Set(
      techs
        .filter((t) => openSlots(today, t.profile.availabilities, busy.filter((b) => b.techId === t.id), now).length > 0)
        .map((t) => t.id)
    );
  }, [techs, busy, now]);
  const filteredTechs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return techs.filter((t) => {
      if (q && !t.name.toLowerCase().includes(q) && !t.location.toLowerCase().includes(q)) return false;
      if (location && t.location !== location) return false;
      if (service !== 'All' && ![...(t.profile.tools ?? []), ...(t.profile.designs ?? [])].includes(service)) return false;
      if (availableToday && !availableIds.has(t.id)) return false;
      return true;
    }).sort((a, b) => Number(isPaused(a.profile)) - Number(isPaused(b.profile))); // paused artists go last
  }, [techs, search, location, service, availableToday, availableIds]);

  if (!user || !userProfile) return <CenterMessage loading />;

  const paused = isTech && isPaused(userProfile.nailTechProfile);
  if (isTech && !isCustomer) return <ArtistDashboard firstName={userProfile.firstName} paused={paused} status={status} />;
  if (isCustomer && (loading || !blocked)) return <CenterMessage loading title="Loading nail techs..." />;

  const hasFilters = !!location || service !== 'All' || availableToday;

  const listHeader = (
    <>
      <HomeHeader title="Nail Techs Near You" />

      <View style={styles.searchRow}>
        <Ionicons name="search-outline" size={20} color={Polished.colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search by name or location..."
          placeholderTextColor={Polished.colors.textMuted}
          value={search}
          onChangeText={setSearch}
          returnKeyType="search"
        />
        {search ? (
          <TouchableOpacity onPress={() => setSearch('')} hitSlop={8}>
            <Ionicons name="close-circle" size={20} color={Polished.colors.textMuted} />
          </TouchableOpacity>
        ) : null}
        <Chip label="Filters" selected={hasFilters || filtersOpen} onPress={() => setFiltersOpen(!filtersOpen)} />
      </View>

      {filtersOpen && (
        <>
          <FilterRow label="Availability">
            <Chip label="Available today" selected={availableToday} onPress={() => setAvailableToday(!availableToday)} />
          </FilterRow>
          <FilterRow label="Location">
            {['All', ...LOCATION_OPTIONS].map((loc) => (
              <Chip
                key={loc}
                label={loc}
                selected={loc === 'All' ? !location : location === loc}
                onPress={() => setLocation(loc === 'All' || location === loc ? '' : loc)}
              />
            ))}
          </FilterRow>
          <FilterRow label="Service">
            {SERVICE_OPTIONS.map((svc) => (
              <Chip key={svc} label={svc} selected={service === svc} onPress={() => setService(svc)} />
            ))}
          </FilterRow>
          {hasFilters && (
            <View style={styles.gapBelow}>
              <Chip
                label="Clear all filters"
                onPress={() => {
                  setLocation('');
                  setService('All');
                  setAvailableToday(false);
                }}
              />
            </View>
          )}
        </>
      )}

      <ApplicationCard />
      {paused && <PausedCard />}
      {isTech && (status.next || status.pendingCount > 0) && <StatusCard status={status} />}

      <FilterRow label="Browse by style">
        {STYLE_OPTIONS.map((design) => (
          <Chip key={design} label={design} selected={service === design} onPress={() => setService(service === design ? 'All' : design)} />
        ))}
      </FilterRow>
    </>
  );

  return (
    <FlatList
      style={ui.screen}
      contentContainerStyle={[ui.tab, { paddingBottom: Polished.spacing.xxxl }]}
      data={filteredTechs}
      keyExtractor={(item) => item.id}
      numColumns={2}
      columnWrapperStyle={styles.gridRow}
      ListHeaderComponent={listHeader}
      ListEmptyComponent={
        <Text style={[ui.body, styles.empty]}>
          {techs.length === 0
            ? 'No nail artists yet. Check back soon!'
            : `No artists match your search or filters.${hasFilters ? ' Try clearing some filters.' : ''}`}
        </Text>
      }
      renderItem={({ item }) => <TechCard tech={item} availableToday={availableIds.has(item.id)} />}
    />
  );
}

function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.gapBelow}>
      <Text style={[ui.muted, { marginBottom: Polished.spacing.sm }]}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={ui.row}>
        {children}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  gapBelow: { marginBottom: Polished.spacing.lg },
  empty: { textAlign: 'center', paddingVertical: Polished.spacing.xxl },
  searchRow: { ...StyleSheet.flatten(ui.card), ...StyleSheet.flatten(ui.row), paddingVertical: Polished.spacing.xs, marginBottom: Polished.spacing.lg },
  searchInput: { ...Polished.typography.body, color: Polished.colors.text, flex: 1, minWidth: 0, paddingVertical: Polished.spacing.sm },
  gridRow: { gap: Polished.spacing.md, marginBottom: Polished.spacing.md },
});
