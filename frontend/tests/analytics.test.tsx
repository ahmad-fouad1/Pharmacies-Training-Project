import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import Analytics from '../src/pages/Analytics';
import { api } from '../src/services/api/client';
import type { AnalyticsOverview, AttentionRow, LeaderboardEntry, LowPerformer } from '../src/types';

vi.mock('../src/services/api/client', () => ({
  api: {
    getAnalyticsOverview: vi.fn(),
    redoSubmission: vi.fn(),
  },
  getToken: () => '',
  setToken: vi.fn(),
  clearToken: vi.fn(),
}));

vi.mock('../src/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'admin1', name: 'أحمد المدير', role: 'ADMIN', status: 'ACTIVE' },
    logout: vi.fn(),
  }),
}));

function pad2(value: number) {
  return String(value).padStart(2, '0');
}

function monthDate(monthOffset: number, day: number): string {
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth() + monthOffset, day);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function expectedDdMmYyyy(isoDate: string): string {
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}

const THIS_MONTH_DAY_2 = monthDate(0, 2);
const THIS_MONTH_DAY_3 = monthDate(0, 3);
const PREV_MONTH_DAY_15 = monthDate(-1, 15);
const PREV_MONTH_DAY_20 = monthDate(-1, 20);

function buildOverview(): AnalyticsOverview {
  const leaderboard: LeaderboardEntry[] = Array.from({ length: 14 }, (_, idx) => ({
    rank: idx + 1,
    totalRanked: 14,
    branchRank: idx + 1,
    branchTotal: 14,
    userId: `u${idx + 1}`,
    name: idx === 0 ? 'سارة أحمد' : idx === 1 ? 'خالد محمود' : `متدرّب ${idx + 1}`,
    branchId: 'b1',
    branchName: 'فرع المدينة',
    score: 9000 - idx * 200,
    coursesCompleted: 5,
    totalCoursesAssigned: 6,
    completionRate: 83,
  }));

  const lateOrOverdue: AttentionRow[] = [
    {
      assignmentId: 'att1',
      userId: 'u1',
      name: 'سارة أحمد',
      phone: '01011111111',
      branchName: 'فرع المدينة',
      courseId: 'c1',
      courseTitle: 'سلامة الدواء',
      kind: 'OVERDUE',
      dueDate: THIS_MONTH_DAY_2,
      completedAt: null,
    },
    {
      assignmentId: 'att2',
      userId: 'u1',
      name: 'سارة أحمد',
      phone: '01011111111',
      branchName: 'فرع المدينة',
      courseId: 'c2',
      courseTitle: 'التعامل مع العملاء',
      kind: 'LATE',
      dueDate: PREV_MONTH_DAY_15,
      completedAt: `${PREV_MONTH_DAY_20}T10:00:00.000Z`,
    },
    {
      assignmentId: 'att3',
      userId: 'u2',
      name: 'خالد محمود',
      phone: '01022222222',
      branchName: 'فرع الشمال',
      courseId: 'c1',
      courseTitle: 'سلامة الدواء',
      kind: 'OVERDUE',
      dueDate: PREV_MONTH_DAY_15,
      completedAt: null,
    },
    {
      assignmentId: 'att4',
      userId: 'u3',
      name: 'عمر يوسف',
      phone: '01033333333',
      branchName: 'فرع المدينة',
      courseId: 'c3',
      courseTitle: 'مقدمة في علم الأدوية',
      kind: 'LATE',
      dueDate: THIS_MONTH_DAY_2,
      completedAt: `${THIS_MONTH_DAY_3}T09:00:00.000Z`,
    },
  ];

  const lowPerformers: LowPerformer[] = [
    {
      assignmentId: 'low1',
      submissionId: 'sub1',
      userId: 'u1',
      name: 'سارة أحمد',
      branchName: 'فرع المدينة',
      courseId: 'c1',
      courseTitle: 'سلامة الدواء',
      performanceRate: 32,
      dueDate: THIS_MONTH_DAY_2,
      completedAt: `${THIS_MONTH_DAY_2}T11:00:00.000Z`,
    },
    {
      assignmentId: 'low2',
      submissionId: null,
      userId: 'u1',
      name: 'سارة أحمد',
      branchName: 'فرع المدينة',
      courseId: 'c2',
      courseTitle: 'التعامل مع العملاء',
      performanceRate: 44,
      dueDate: PREV_MONTH_DAY_15,
      completedAt: `${PREV_MONTH_DAY_15}T12:00:00.000Z`,
    },
    {
      assignmentId: 'low3',
      submissionId: 'sub3',
      userId: 'u2',
      name: 'خالد محمود',
      branchName: 'فرع الشمال',
      courseId: 'c3',
      courseTitle: 'مقدمة في علم الأدوية',
      performanceRate: 38,
      dueDate: PREV_MONTH_DAY_20,
      completedAt: `${PREV_MONTH_DAY_20}T12:00:00.000Z`,
    },
  ];

  return {
    leaderboard,
    attention: { lateOrOverdue, lowPerformers },
    branches: [
      { branchId: 'b1', branchName: 'فرع المدينة', learnerCount: 10, averageScore: 7800 },
      { branchId: 'b2', branchName: 'فرع الشمال', learnerCount: 4, averageScore: 6500 },
    ],
    lowThreshold: 50,
    branchId: null,
    branchScoped: false,
  };
}

function renderAnalytics() {
  return render(
    <MemoryRouter initialEntries={['/analytics']}>
      <Analytics />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.getAnalyticsOverview).mockResolvedValue(buildOverview());
});

describe('Analytics page Option A UX', () => {
  it('renders all rows inside scrollable tables with numerical DD/MM/YYYY dates and no 10-row cutoff', async () => {
    renderAnalytics();
    await waitFor(() => expect(document.querySelectorAll('.an-board-row')).toHaveLength(14));

    const attentionSection = screen.getByRole('region', { name: 'متأخر أو تجاوز الموعد' });
    const lowSection = screen.getByRole('region', { name: 'أقل من الحد المحدّد' });

    expect(attentionSection.querySelector('.an-scroll-box')).toBeTruthy();
    expect(lowSection.querySelector('.an-scroll-box')).toBeTruthy();

    // Numerical DD/MM/YYYY formatting in both tables
    expect(attentionSection.textContent).toContain(expectedDdMmYyyy(THIS_MONTH_DAY_2));
    expect(attentionSection.textContent).toContain(expectedDdMmYyyy(PREV_MONTH_DAY_20));
    expect(lowSection.textContent).toContain(expectedDdMmYyyy(THIS_MONTH_DAY_2));
    expect(lowSection.textContent).toContain(expectedDdMmYyyy(PREV_MONTH_DAY_15));
  });

  it('filters "متأخر أو تجاوز الموعد" by this month, kind, and search (without course/sort dropdowns)', async () => {
    renderAnalytics();
    await waitFor(() => expect(document.querySelectorAll('.an-alert-row')).toHaveLength(4));

    const attentionSection = screen.getByRole('region', { name: 'متأخر أو تجاوز الموعد' });
    const lowSection = screen.getByRole('region', { name: 'أقل من الحد المحدّد' });

    expect(attentionSection.querySelectorAll('select')).toHaveLength(0);
    expect(lowSection.querySelectorAll('select')).toHaveLength(0);

    // This month filter -> only att1 (due THIS_MONTH_DAY_2) and att4 (completed THIS_MONTH_DAY_3)
    fireEvent.click(within(attentionSection).getByRole('button', { name: /هذا الشهر/ }));
    expect(attentionSection.querySelectorAll('.an-alert-row')).toHaveLength(2);

    // Combine with OVERDUE kind -> only att1
    fireEvent.click(within(attentionSection).getByRole('button', { name: /تجاوز الموعد/ }));
    expect(attentionSection.querySelectorAll('.an-alert-row')).toHaveLength(1);
    expect(attentionSection.querySelector('.an-alert-row')?.textContent).toContain('سارة أحمد');

    // Clear filters -> back to 4
    fireEvent.click(within(attentionSection).getByRole('button', { name: 'مسح الفلاتر' }));
    expect(attentionSection.querySelectorAll('.an-alert-row')).toHaveLength(4);

    // Search by course title -> matches 2 rows for سلامة الدواء
    fireEvent.change(within(attentionSection).getByLabelText('بحث في قائمة متأخر أو تجاوز الموعد'), {
      target: { value: 'سلامة الدواء' },
    });
    expect(attentionSection.querySelectorAll('.an-alert-row')).toHaveLength(2);

    // Search by student name -> narrows to خالد محمود
    fireEvent.change(within(attentionSection).getByLabelText('بحث في قائمة متأخر أو تجاوز الموعد'), {
      target: { value: 'خالد' },
    });
    expect(attentionSection.querySelectorAll('.an-alert-row')).toHaveLength(1);
    expect(attentionSection.querySelector('.an-alert-row')?.textContent).toContain('خالد محمود');
  });

  it('groups "متأخر أو تجاوز الموعد" by student and expands/collapses student courses', async () => {
    renderAnalytics();
    await waitFor(() => expect(document.querySelectorAll('.an-alert-row')).toHaveLength(4));

    const attentionSection = screen.getByRole('region', { name: 'متأخر أو تجاوز الموعد' });
    fireEvent.click(within(attentionSection).getByRole('button', { name: 'تجميع حسب المتدرّب' }));

    // 4 assignments across 3 unique students (u1 has 2, u2 has 1, u3 has 1)
    const groups = attentionSection.querySelectorAll('.an-group-card');
    expect(groups).toHaveLength(3);
    expect(groups[0].textContent).toContain('سارة أحمد');
    expect(groups[0].querySelectorAll('.an-group-subrow')).toHaveLength(0);

    // Expand first student (سارة أحمد) -> 2 courses shown
    fireEvent.click(groups[0].querySelector('.an-group-trigger')!);
    expect(groups[0].querySelectorAll('.an-group-subrow')).toHaveLength(2);

    // Expand all -> total 4 subrows across all 3 students
    fireEvent.click(within(attentionSection).getByRole('button', { name: 'توسيع الكل' }));
    expect(attentionSection.querySelectorAll('.an-group-subrow')).toHaveLength(4);

    // Collapse all -> 0 subrows
    fireEvent.click(within(attentionSection).getByRole('button', { name: 'طي الكل' }));
    expect(attentionSection.querySelectorAll('.an-group-subrow')).toHaveLength(0);
  });

  it('filters "أقل من الحد المحدّد" by this month, reviewable-only, and groups by student', async () => {
    renderAnalytics();
    await waitFor(() => expect(document.querySelectorAll('.an-low-row')).toHaveLength(3));

    const lowSection = screen.getByRole('region', { name: 'أقل من الحد المحدّد' });

    // This month -> only low1 (completed THIS_MONTH_DAY_2)
    fireEvent.click(within(lowSection).getByRole('button', { name: /هذا الشهر/ }));
    expect(lowSection.querySelectorAll('.an-low-row')).toHaveLength(1);
    expect(lowSection.querySelector('.an-low-row')?.textContent).toContain('سلامة الدواء');

    // Clear filters -> back to 3
    fireEvent.click(within(lowSection).getByRole('button', { name: 'مسح الفلاتر' }));
    expect(lowSection.querySelectorAll('.an-low-row')).toHaveLength(3);

    // Reviewable only -> low1 and low3 (2 rows with submissionId)
    fireEvent.click(within(lowSection).getByRole('button', { name: /قابل للمراجعة/ }));
    expect(lowSection.querySelectorAll('.an-low-row')).toHaveLength(2);

    // Reset & group by student -> 2 students (سارة أحمد with 2 courses, خالد محمود with 1 course)
    fireEvent.click(within(lowSection).getByRole('button', { name: 'مسح الفلاتر' }));
    fireEvent.click(within(lowSection).getByRole('button', { name: 'تجميع حسب المتدرّب' }));

    const groups = lowSection.querySelectorAll('.an-group-card');
    expect(groups).toHaveLength(2);
    expect(groups[0].textContent).toContain('سارة أحمد');
    expect(groups[0].textContent).toContain('32%');

    fireEvent.click(groups[0].querySelector('.an-group-trigger')!);
    expect(groups[0].querySelectorAll('.an-group-subrow')).toHaveLength(2);
  });

  it('searches the leaderboard table without losing ranks', async () => {
    renderAnalytics();
    await waitFor(() => expect(document.querySelectorAll('.an-board-row')).toHaveLength(14));

    fireEvent.change(screen.getByLabelText('بحث في قائمة أفضل المتدرّبين'), {
      target: { value: 'خالد' },
    });
    const rows = document.querySelectorAll('.an-board-row');
    expect(rows).toHaveLength(1);
    expect(rows[0].querySelector('.an-rank')?.textContent).toBe('2');
  });
});
