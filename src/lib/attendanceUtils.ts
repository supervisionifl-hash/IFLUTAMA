import type {
  AdminMember,
  AttendanceDetailGroup,
  AttendanceDetailItem,
  AttendanceEvent,
  AttendanceMeeting,
  AttendanceSummaryDetail,
  MemberCategory,
} from './types';

/** Default events provided as a one-click seed option for admins. */
export const DEFAULT_ATTENDANCE_EVENTS: Array<{
  id: string;
  name: string;
  type: 'program' | 'projek';
  order: number;
}> = [
  { id: 'evt-aku-pintar-1', name: 'Aku Pintar 1', type: 'program', order: 1 },
  { id: 'evt-aku-pintar-2', name: 'Aku Pintar 2', type: 'program', order: 2 },
  { id: 'evt-gtg', name: 'GTG', type: 'projek', order: 1 },
  { id: 'evt-gtc-x-yq', name: 'GTC x YQ', type: 'projek', order: 2 },
];

export const MEMBER_CATEGORY_LABELS: Record<MemberCategory, string> = {
  staf: 'Staf',
  dirman: 'Direktur/Manajer',
  tidak_dinilai: 'Tidak Dinilai',
};

/** Local truncate2 helper to keep attendanceUtils self-contained and pure. */
export function truncate2Num(val: number): number {
  const epsilon = 1e-9;
  const shifted = val >= 0 ? Math.floor((val + epsilon) * 100) : Math.ceil((val - epsilon) * 100);
  return shifted / 100;
}

export function formatNumId(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return truncate2Num(val).toFixed(2).replace('.', ',');
}

export function getMemberCategory(member?: Pick<AdminMember, 'kategori'> | null): MemberCategory {
  if (!member?.kategori) return 'staf';
  if (member.kategori === 'dirman' || member.kategori === 'tidak_dinilai' || member.kategori === 'staf') {
    return member.kategori;
  }
  return 'staf';
}

export function getMemberEventIds(
  member?: Pick<AdminMember, 'kategori' | 'eventIds'> | null
): string[] {
  if (!member) return [];
  if (getMemberCategory(member) !== 'staf') return [];
  if (!Array.isArray(member.eventIds)) return [];
  return Array.from(new Set(member.eventIds.filter((id) => typeof id === 'string' && id.trim().length > 0)));
}

export function normalizeMemberCategoryInput(raw: string): MemberCategory | null {
  const clean = raw.trim().toLowerCase().replace(/[\s\-]+/g, '_');
  if (!clean) return 'staf';
  if (clean === 'staf' || clean === 'staff' || clean === 'anggota') return 'staf';
  if (
    clean === 'dirman' ||
    clean === 'direktur_manajer' ||
    clean === 'direktur/manajer' ||
    clean === 'direktur_&_manajer' ||
    clean === 'direktur' ||
    clean === 'manajer' ||
    clean === 'manager' ||
    clean === 'director'
  ) {
    return 'dirman';
  }
  if (
    clean === 'tidak_dinilai' ||
    clean === 'tidakdinilai' ||
    clean === 'non_dinilai' ||
    clean === 'dikecualikan' ||
    clean === 'exempt' ||
    clean === 'ed'
  ) {
    return 'tidak_dinilai';
  }
  return null;
}

export function sortEvents(events: AttendanceEvent[]): AttendanceEvent[] {
  return [...events].sort((a, b) => {
    if (a.type !== b.type) {
      return a.type === 'program' ? -1 : 1;
    }
    if (a.order !== b.order) return a.order - b.order;
    return a.name.localeCompare(b.name, 'id');
  });
}

export function sortMeetings(meetings: AttendanceMeeting[]): AttendanceMeeting[] {
  return [...meetings].sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    if ((a.date || '') !== (b.date || '')) return (a.date || '').localeCompare(b.date || '');
    return a.name.localeCompare(b.name, 'id');
  });
}

/**
 * Determine whether a member is a participant of a meeting:
 * - tidak_dinilai: never participates
 * - event: only staf who belong to at least one event in meeting.eventIds
 * - bersama: all staf, plus dirman ONLY when meeting.includeDirman === true
 * - dirman: only dirman
 */
export function isMemberParticipantInMeeting(
  member: Pick<AdminMember, 'kategori' | 'eventIds'>,
  meeting: Pick<AttendanceMeeting, 'jenis' | 'eventIds' | 'includeDirman'>
): boolean {
  const cat = getMemberCategory(member);
  if (cat === 'tidak_dinilai') return false;

  if (meeting.jenis === 'dirman') {
    return cat === 'dirman';
  }

  if (meeting.jenis === 'bersama') {
    if (cat === 'staf') return true;
    return cat === 'dirman' && Boolean(meeting.includeDirman);
  }

  // jenis === 'event'
  if (cat !== 'staf') return false;
  const mEventIds = new Set(getMemberEventIds(member));
  if (mEventIds.size === 0) return false;
  return (meeting.eventIds ?? []).some((eid) => mEventIds.has(eid));
}

export function getMeetingParticipants(
  members: AdminMember[],
  meeting: Pick<AttendanceMeeting, 'jenis' | 'eventIds' | 'includeDirman'>
): AdminMember[] {
  return members
    .filter((m) => isMemberParticipantInMeeting(m, meeting))
    .sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

export function formatMeetingDateShort(isoDate?: string): string {
  if (!isoDate?.trim()) return '—';
  const clean = isoDate.trim();
  const parsed = new Date(clean.length === 10 ? `${clean}T00:00:00` : clean);
  if (Number.isNaN(parsed.getTime())) return clean;
  return parsed.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function isMeetingBeforeJoinDate(
  member: Pick<AdminMember, 'joinDate'>,
  meeting: Pick<AttendanceMeeting, 'date'>
): boolean {
  const join = (member.joinDate ?? '').trim();
  const mDate = (meeting.date ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(join)) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(mDate)) return false;
  return mDate < join;
}

export function getMeetingEffectiveLabel(
  item: Pick<
    AttendanceDetailItem,
    | 'sifat'
    | 'present'
    | 'attendanceValue'
    | 'activenessValue'
    | 'attendanceMissingZero'
    | 'activenessMissingZero'
    | 'counted'
    | 'excluded'
    | 'excludedReason'
  >
): { attendanceText: string; activenessText: string } {
  if (!item.counted || item.excluded) {
    return { attendanceText: '-', activenessText: '-' };
  }
  const att =
    item.sifat === 'wajib' && item.attendanceMissingZero
      ? '0*'
      : item.attendanceValue !== null
        ? formatNumId(item.attendanceValue)
        : '-';
  const act =
    item.sifat === 'wajib' && item.activenessMissingZero
      ? '0*'
      : item.activenessValue !== null
        ? formatNumId(item.activenessValue)
        : '-';
  return { attendanceText: att, activenessText: act };
}

export function getAttendanceSectionTitle(memberCategory?: MemberCategory): string {
  return memberCategory === 'dirman'
    ? 'Kehadiran & Keaktifan Direktur/Manajer'
    : 'Rincian Kehadiran & Keaktifan';
}

export function hasCompletedMeetings(meetings?: AttendanceMeeting[]): boolean {
  return Array.isArray(meetings) && meetings.some((m) => m.status === 'selesai');
}

/**
 * Compute full Attendance & Activeness detail for a single member from completed meetings.
 * Implements rules D1–D6 verbatim:
 * - Non-participants are excluded
 * - Mandatory meetings: blank/null counts as 0 (displayed as 0*)
 * - Optional meetings: present === true => 100/100; otherwise excluded ("-")
 * - Overall averages are flat across ALL counted meetings (NOT averaged per event first)
 * - Component = truncate2((avgAtt + avgAct) / 2), or null if countedCount === 0
 */
export function computeAttendanceFromMeetings(params: {
  member: Pick<AdminMember, 'id' | 'kategori' | 'eventIds' | 'joinDate'>;
  events: AttendanceEvent[];
  meetings: AttendanceMeeting[];
}): AttendanceSummaryDetail {
  const { member, events, meetings } = params;
  const cat = getMemberCategory(member);
  const memberEventIds = getMemberEventIds(member);
  const sortedEvents = sortEvents(events);
  const eventById = new Map(sortedEvents.map((e) => [e.id, e]));
  const memberEventNames = memberEventIds
    .map((id) => eventById.get(id)?.name)
    .filter((n): n is string => Boolean(n));

  const completed = sortMeetings(meetings.filter((m) => m.status === 'selesai'));

  const groupMap = new Map<string, AttendanceDetailGroup>();
  const orderedGroupIds: string[] = [];

  const ensureGroup = (
    groupId: string,
    groupTitle: string,
    groupType: AttendanceDetailGroup['groupType']
  ): AttendanceDetailGroup => {
    let grp = groupMap.get(groupId);
    if (!grp) {
      grp = {
        groupId,
        groupTitle,
        groupType,
        items: [],
        subtotalAttendance: null,
        subtotalActiveness: null,
        countedCount: 0,
      };
      groupMap.set(groupId, grp);
      orderedGroupIds.push(groupId);
    }
    return grp;
  };

  let countedCount = 0;
  let attendanceSum = 0;
  let activenessSum = 0;

  for (const meeting of completed) {
    if (!isMemberParticipantInMeeting(member, meeting)) continue;

    const entry = meeting.entries?.[member.id];
    const eventNames = (meeting.eventIds ?? [])
      .map((eid) => eventById.get(eid)?.name)
      .filter((n): n is string => Boolean(n));

    let counted = false;
    let excluded = false;
    let excludedReason: AttendanceDetailItem['excludedReason'] = null;
    let attendanceValue: number | null = null;
    let activenessValue: number | null = null;
    let attendanceMissingZero = false;
    let activenessMissingZero = false;
    let present: boolean | null = null;

    if (isMeetingBeforeJoinDate(member, meeting)) {
      excluded = true;
      excludedReason = 'before_join';
      counted = false;
    } else if (entry?.excluded === true) {
      excluded = true;
      excludedReason = 'excluded';
      counted = false;
    } else if (meeting.sifat === 'wajib') {
      counted = true;
      const rawAtt = entry?.attendance;
      const rawAct = entry?.activeness;
      if (typeof rawAtt === 'number' && Number.isFinite(rawAtt) && rawAtt >= 0 && rawAtt <= 100) {
        attendanceValue = truncate2Num(rawAtt);
      } else {
        attendanceValue = 0;
        attendanceMissingZero = true;
      }
      if (typeof rawAct === 'number' && Number.isFinite(rawAct) && rawAct >= 0 && rawAct <= 100) {
        activenessValue = truncate2Num(rawAct);
      } else {
        activenessValue = 0;
        activenessMissingZero = true;
      }
      countedCount += 1;
      attendanceSum += attendanceValue;
      activenessSum += activenessValue;
    } else {
      // tidak_wajib
      present = entry?.present === true;
      if (present) {
        counted = true;
        attendanceValue = 100;
        activenessValue = 100;
        countedCount += 1;
        attendanceSum += 100;
        activenessSum += 100;
      } else {
        counted = false;
        attendanceValue = null;
        activenessValue = null;
      }
    }

    const detailItem: AttendanceDetailItem = {
      meetingId: meeting.id,
      meetingName: meeting.name,
      date: meeting.date || '',
      sifat: meeting.sifat,
      jenis: meeting.jenis,
      eventNames,
      present,
      attendanceValue,
      activenessValue,
      attendanceMissingZero,
      activenessMissingZero,
      counted,
      excluded,
      excludedReason,
    };

    if (meeting.jenis === 'event') {
      const matchedEvents = (meeting.eventIds ?? [])
        .filter((eid) => memberEventIds.includes(eid))
        .map((eid) => eventById.get(eid))
        .filter((e): e is AttendanceEvent => Boolean(e));

      if (matchedEvents.length === 1) {
        const ev = matchedEvents[0];
        const grp = ensureGroup(`ev:${ev.id}`, ev.name, ev.type);
        grp.items.push(detailItem);
      } else if (matchedEvents.length > 1) {
        const sortedMatched = sortEvents(matchedEvents);
        const grpId = `combo:${sortedMatched.map((e) => e.id).join('+')}`;
        const grpTitle = sortedMatched.map((e) => e.name).join(' & ');
        const grpType = sortedMatched[0].type;
        const grp = ensureGroup(grpId, grpTitle, grpType);
        grp.items.push(detailItem);
      } else {
        const grp = ensureGroup('ev:other', 'Event Lainnya', 'program');
        grp.items.push(detailItem);
      }
    } else if (meeting.jenis === 'dirman') {
      const grp = ensureGroup('dirman', 'Pertemuan Direktur/Manajer', 'dirman');
      grp.items.push(detailItem);
    } else {
      const grp = ensureGroup('bersama', 'Event Bersama', 'bersama');
      grp.items.push(detailItem);
    }
  }

  // Sort groups: program/projek events in configured order, then combo, then dirman, then bersama
  const eventOrderIndex = new Map(sortedEvents.map((e, idx) => [e.id, idx]));
  const groups = orderedGroupIds
    .map((id) => groupMap.get(id)!)
    .sort((a, b) => {
      const rank = (g: AttendanceDetailGroup) => {
        if (g.groupId.startsWith('ev:')) {
          const eid = g.groupId.slice(3);
          const idx = eventOrderIndex.get(eid);
          return idx !== undefined ? idx : 900;
        }
        if (g.groupId.startsWith('combo:')) return 950;
        if (g.groupType === 'dirman') return 1000;
        return 1100; // bersama always last
      };
      return rank(a) - rank(b);
    })
    .map((grp) => {
      let gCount = 0;
      let gAttSum = 0;
      let gActSum = 0;
      for (const item of grp.items) {
        if (!item.counted) continue;
        gCount += 1;
        gAttSum += item.attendanceValue ?? 0;
        gActSum += item.activenessValue ?? 0;
      }
      return {
        ...grp,
        countedCount: gCount,
        subtotalAttendance: gCount > 0 ? truncate2Num(gAttSum / gCount) : null,
        subtotalActiveness: gCount > 0 ? truncate2Num(gActSum / gCount) : null,
      };
    });

  const attSumClean = truncate2Num(attendanceSum);
  const actSumClean = truncate2Num(activenessSum);
  const attendanceAvg = countedCount > 0 ? truncate2Num(attendanceSum / countedCount) : null;
  const activenessAvg = countedCount > 0 ? truncate2Num(activenessSum / countedCount) : null;
  const componentScore =
    attendanceAvg !== null && activenessAvg !== null
      ? truncate2Num((attendanceAvg + activenessAvg) / 2)
      : null;

  const attendanceFormula =
    countedCount > 0
      ? `${formatNumId(attSumClean)} / ${countedCount} = ${formatNumId(attendanceAvg)}`
      : 'Tidak ada pertemuan yang dihitung.';
  const activenessFormula =
    countedCount > 0
      ? `${formatNumId(actSumClean)} / ${countedCount} = ${formatNumId(activenessAvg)}`
      : 'Tidak ada pertemuan yang dihitung.';
  const componentFormula =
    attendanceAvg !== null && activenessAvg !== null
      ? `(${formatNumId(attendanceAvg)} + ${formatNumId(activenessAvg)}) / 2 = ${formatNumId(componentScore)}`
      : '—';

  return {
    mode: 'meetings',
    memberCategory: cat,
    memberEventIds,
    memberEventNames,
    groups,
    countedCount,
    attendanceSum: attSumClean,
    activenessSum: actSumClean,
    attendanceAvg,
    activenessAvg,
    componentScore,
    attendanceFormula,
    activenessFormula,
    componentFormula,
  };
}

/** Build a clean summary object for event & dirman recap cards in Admin. */
export interface EventRecapRow {
  eventId: string;
  eventName: string;
  eventType: 'program' | 'projek';
  memberCount: number;
  completedMeetingCount: number;
  draftMeetingCount: number;
  avgAttendance: number | null;
  avgActiveness: number | null;
  avgComponent: number | null;
}

export function computeEventRecaps(params: {
  members: AdminMember[];
  events: AttendanceEvent[];
  meetings: AttendanceMeeting[];
}): EventRecapRow[] {
  const { members, events, meetings } = params;
  return sortEvents(events).map((ev) => {
    const participants = members.filter(
      (m) => getMemberCategory(m) === 'staf' && getMemberEventIds(m).includes(ev.id)
    );
    const evMeetings = meetings.filter(
      (mt) => mt.jenis === 'event' && (mt.eventIds ?? []).includes(ev.id)
    );
    const completedEvMeetings = evMeetings.filter((mt) => mt.status === 'selesai');
    const draftEvMeetings = evMeetings.filter((mt) => mt.status === 'draf');

    let attSum = 0;
    let actSum = 0;
    let count = 0;
    for (const mt of completedEvMeetings) {
      for (const m of participants) {
        if (isMeetingBeforeJoinDate(m, mt)) continue;
        const entry = mt.entries?.[m.id];
        if (entry?.excluded === true) continue;
        if (mt.sifat === 'wajib') {
          const att =
            typeof entry?.attendance === 'number' && Number.isFinite(entry.attendance)
              ? entry.attendance
              : 0;
          const act =
            typeof entry?.activeness === 'number' && Number.isFinite(entry.activeness)
              ? entry.activeness
              : 0;
          attSum += att;
          actSum += act;
          count += 1;
        } else if (entry?.present === true) {
          attSum += 100;
          actSum += 100;
          count += 1;
        }
      }
    }

    const avgAttendance = count > 0 ? truncate2Num(attSum / count) : null;
    const avgActiveness = count > 0 ? truncate2Num(actSum / count) : null;
    const avgComponent =
      avgAttendance !== null && avgActiveness !== null
        ? truncate2Num((avgAttendance + avgActiveness) / 2)
        : null;

    return {
      eventId: ev.id,
      eventName: ev.name,
      eventType: ev.type,
      memberCount: participants.length,
      completedMeetingCount: completedEvMeetings.length,
      draftMeetingCount: draftEvMeetings.length,
      avgAttendance,
      avgActiveness,
      avgComponent,
    };
  });
}

export function computeDirmanRecap(params: {
  members: AdminMember[];
  events: AttendanceEvent[];
  meetings: AttendanceMeeting[];
}): {
  memberCount: number;
  completedMeetingCount: number;
  avgAttendance: number | null;
  avgActiveness: number | null;
  avgComponent: number | null;
} {
  const { members, events, meetings } = params;
  const dirmanMembers = members.filter((m) => getMemberCategory(m) === 'dirman');
  const completedDirmanMeetings = meetings.filter(
    (mt) =>
      mt.status === 'selesai' &&
      (mt.jenis === 'dirman' || (mt.jenis === 'bersama' && mt.includeDirman))
  );

  let attSum = 0;
  let actSum = 0;
  let count = 0;
  for (const m of dirmanMembers) {
    const detail = computeAttendanceFromMeetings({ member: m, events, meetings });
    if (detail.attendanceAvg !== null && detail.activenessAvg !== null) {
      attSum += detail.attendanceAvg;
      actSum += detail.activenessAvg;
      count += 1;
    }
  }
  const avgAttendance = count > 0 ? truncate2Num(attSum / count) : null;
  const avgActiveness = count > 0 ? truncate2Num(actSum / count) : null;
  const avgComponent =
    avgAttendance !== null && avgActiveness !== null
      ? truncate2Num((avgAttendance + avgActiveness) / 2)
      : null;

  return {
    memberCount: dirmanMembers.length,
    completedMeetingCount: completedDirmanMeetings.length,
    avgAttendance,
    avgActiveness,
    avgComponent,
  };
}

export interface UnfilledMandatoryItem {
  memberId: string;
  memberName: string;
  meetingId: string;
  meetingName: string;
  date: string;
  missingAttendance: boolean;
  missingActiveness: boolean;
}

/**
 * C3: List every completed mandatory meeting cell that has not been filled
 * for an active participant (excluding C1 before-join-date and C2 excluded entries).
 */
export function getUnfilledMandatoryMeetings(params: {
  members: AdminMember[];
  meetings: AttendanceMeeting[];
}): UnfilledMandatoryItem[] {
  const { members, meetings } = params;
  const completedMandatory = sortMeetings(
    meetings.filter((m) => m.status === 'selesai' && m.sifat === 'wajib')
  );
  const result: UnfilledMandatoryItem[] = [];
  for (const mt of completedMandatory) {
    for (const m of members) {
      if (!isMemberParticipantInMeeting(m, mt)) continue;
      if (isMeetingBeforeJoinDate(m, mt)) continue;
      const entry = mt.entries?.[m.id];
      if (entry?.excluded === true) continue;
      const missingAttendance =
        typeof entry?.attendance !== 'number' || !Number.isFinite(entry.attendance);
      const missingActiveness =
        typeof entry?.activeness !== 'number' || !Number.isFinite(entry.activeness);
      if (missingAttendance || missingActiveness) {
        result.push({
          memberId: m.id,
          memberName: m.name,
          meetingId: mt.id,
          meetingName: mt.name,
          date: mt.date || '',
          missingAttendance,
          missingActiveness,
        });
      }
    }
  }
  return result;
}
