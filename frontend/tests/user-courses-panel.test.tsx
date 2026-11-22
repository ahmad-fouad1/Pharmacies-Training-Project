import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import UsersPage from '../src/pages/UsersPage';
import { api } from '../src/services/api/client';
import type { AdminAssignment, AssignmentStatus, PaginationMeta, StudentListItem } from '../src/types';

vi.mock('../src/services/api/client', () => ({
  api: {
    listStudents: vi.fn(),
    listAssignments: vi.fn(),
    getStudent: vi.fn(),
    activateStudent: vi.fn(),
    inactivateStudent: vi.fn(),
    setStudentRole: vi.fn(),
    deleteStudent: vi.fn(),
    promoteStudent: vi.fn(),
    updateStudentEmail: vi.fn(),
    adminResetPassword: vi.fn(),
    listAccountRequests: vi.fn(),
    accountRequestCount: vi.fn(),
    pendingSubmissionCount: vi.fn(),
    previewAccountRequestAutoAssign: vi.fn(),
    approveAccountRequest: vi.fn(),
  },
  getToken: () => '',
  setToken: vi.fn(),
  clearToken: vi.fn(),
}));

const authMock = vi.hoisted(() => ({ role: 'ADMIN' as 'ADMIN' | 'MANAGER' }));
vi.mock('../src/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'admin1', name: 'أحمد المدير', role: authMock.role, status: 'ACTIVE' },
    logout: vi.fn(),
  }),
}));

const meta = (total: number, page: number, pageSize: number): PaginationMeta => ({
  total,
  page,
  pageSize,
  pageCount: Math.max(1, Math.ceil(total / pageSize)),
});

function student(id: string, name: string, status: StudentListItem['status'], role: StudentListItem['role']): StudentListItem {
  return {
    id, name, phone: `0100000000${id.slice(1)}`, email: null, gender: 'MALE',
    status, role, createdAt: '2026-09-01T08:00:00.000Z',
    branch: { id: 'b1', name: 'فرع المدينة' }, job: { id: 'j1', name: 'صيدلي' },
  };
}

const ROSTER: StudentListItem[] = [
  student('u1', 'سارة أحمد', 'ACTIVE', 'STUDENT'),
  student('u2', 'خالد محمود', 'ACTIVE', 'MANAGER'),
  student('u3', 'ليلى حسن', 'INACTIVE', 'STUDENT'),
  student('u4', 'عمر يوسف', 'ACTIVE', 'STUDENT'),
  student('u5', 'نور الدين علي', 'SUSPENDED', 'STUDENT'),
];

function assignment(id: string, userId: string, courseId: string, title: string, status: AssignmentStatus, rate: number | null, extra: Partial<AdminAssignment> = {}): AdminAssignment {
  const owner = ROSTER.find((s) => s.id === userId)!;
  return {
    id, userId,
    user: { id: userId, name: owner.name, job: owner.job, branch: owner.branch },
    courseId,
    course: { id: courseId, title, status: 'PUBLISHED', videoDuration: 900, defaultDurationDays: 3 },
    durationDays: 3, startDate: '2026-11-10', dueDate: '2026-11-20',
    status,
    startedAt: status === 'NOT_STARTED' ? null : '2026-11-11T08:00:00.000Z',
    completedAt: status === 'COMPLETED' ? '2026-11-14T10:00:00.000Z' : null,
    videoEndedAt: status === 'COMPLETED' ? '2026-11-14T09:30:00.000Z' : null,
    completedLate: false, overdue: false,
    learningPath: null, pathLinkRemovedAt: null,
    performanceRate: rate, skipping: 'NOT_ALLOWED', hidden: false,
    ...extra,
  };
}

const ASSIGNMENTS: Record<string, AdminAssignment[]> = {
  u1: [
    assignment('a1', 'u1', 'c1', 'أساسيات الصيدلة السريرية', 'COMPLETED', 91.5),
    assignment('a2', 'u1', 'c2', 'التعامل مع العملاء وذويهم', 'COMPLETED', 78.25, { hidden: true }),
    assignment('a3', 'u1', 'c3', 'سلامة الدواء وتخزينه', 'IN_PROGRESS', null),
    assignment('a4', 'u1', 'c4', 'مقدمة في علم الأدوية', 'NOT_STARTED', null),
  ],
  u2: [
    assignment('a5', 'u2', 'c1', 'أساسيات الصيدلة السريرية', 'COMPLETED', 64),
    assignment('a6', 'u2', 'c3', 'سلامة الدواء وتخزينه', 'IN_PROGRESS', null),
  ],
  u3: [],
  u4: Array.from({ length: 130 }, (_, i) => {
    const status: AssignmentStatus = (['COMPLETED', 'IN_PROGRESS', 'NOT_STARTED'] as const)[i % 3];
    return assignment(`m${i}`, 'u4', `mc${i}`, `كورس التدريب رقم ${i + 1}`, status, status === 'COMPLETED' ? 50 + (i % 50) + 0.5 : null);
  }),
  u5: [assignment('a7', 'u5', 'c2', 'التعامل مع العملاء وذويهم', 'COMPLETED', 100)],
};

let u5FailedOnce = false;

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/users']}>
      <UsersPage />
    </MemoryRouter>,
  );
}

const rowButton = (index: number) =>
  document.querySelectorAll('.up-row')[index].querySelector('.action-courses') as HTMLButtonElement;

async function openPanel(index: number) {
  fireEvent.click(rowButton(index));
  await waitFor(() => {
    const panel = document.querySelector('.ucp-panel');
    expect(panel).toBeTruthy();
    expect(panel!.querySelector('.ucp-loading')).toBeNull();
  });
  return document.querySelector('.ucp-panel') as HTMLElement;
}

const panelRows = () => [...document.querySelectorAll('.ucp-row')];

beforeEach(() => {
  vi.clearAllMocks();
  authMock.role = 'ADMIN';
  u5FailedOnce = false;
  Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true, writable: true });
  Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true, writable: true });
  Object.defineProperty(document.documentElement, 'clientWidth', { value: 1440, configurable: true });
  Object.defineProperty(document.documentElement, 'clientHeight', { value: 900, configurable: true });

  vi.mocked(api.listStudents).mockImplementation(async (query = {}) => {
    let list = ROSTER.filter((s) => (query.status ? s.status === query.status : true));
    if (query.search) list = list.filter((s) => s.name.includes(query.search!) || s.phone.includes(query.search!));
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    return { students: list.slice((page - 1) * pageSize, page * pageSize), meta: meta(list.length, page, pageSize) };
  });
  vi.mocked(api.listAssignments).mockImplementation(async (query = {}) => {
    const userId = query.userId ?? '';
    if (userId === 'u5' && !u5FailedOnce) {
      u5FailedOnce = true;
      throw new Error('خطأ مؤقت في الخادم — حاول مرة أخرى.');
    }
    const all = ASSIGNMENTS[userId] ?? [];
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    return { assignments: all.slice((page - 1) * pageSize, page * pageSize), meta: meta(all.length, page, pageSize) };
  });
  vi.mocked(api.listAccountRequests).mockResolvedValue({ requests: [], meta: meta(0, 1, 10) });
  vi.mocked(api.accountRequestCount).mockResolvedValue({ meta: meta(0, 1, 1) });
  vi.mocked(api.pendingSubmissionCount).mockResolvedValue({ meta: meta(0, 1, 1) });
});

describe('users directory courses button', () => {
  it('shows the الكورسات button on every row for admins', async () => {
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.up-row')).toHaveLength(5));
    const buttons = [...document.querySelectorAll('.action-courses')];
    expect(buttons).toHaveLength(5);
    buttons.forEach((button) => {
      expect(button.textContent).toContain('الكورسات');
      expect(button.getAttribute('aria-haspopup')).toBe('dialog');
      expect(button.getAttribute('aria-expanded')).toBe('false');
    });
  });

  it('hides the button from branch managers', async () => {
    authMock.role = 'MANAGER';
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.up-row')).toHaveLength(5));
    expect(document.querySelectorAll('.action-courses')).toHaveLength(0);
  });

  it('shows the join date on every row and keeps the server order', async () => {
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.up-row')).toHaveLength(5));
    const joined = [...document.querySelectorAll('.up-joined')];
    expect(joined).toHaveLength(5);
    joined.forEach((el) => {
      expect(el.textContent).toContain('انضم في');
      expect(el.textContent).toContain('2026');
    });
    const names = [...document.querySelectorAll('.up-person-copy strong')].map((el) => el.textContent);
    expect(names).toEqual(ROSTER.map((s) => s.name));
  });
});

describe('user courses panel content', () => {
  it('opens with the learner name, status summary, scores and hidden tag', async () => {
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.up-row')).toHaveLength(5));
    const panel = await openPanel(0);

    await waitFor(() => expect(document.activeElement).toBe(panel));
    expect(panel.querySelector('.ucp-name')?.textContent).toBe('سارة أحمد');
    expect(panel.querySelector('.ucp-count')?.textContent).toBe('4');
    expect([...panel.querySelectorAll('.ucp-summary-item')].map((el) => el.textContent?.trim()))
      .toEqual(['2 مكتملة', '1 قيد التنفيذ', '1 لم تبدأ']);

    const rows = panelRows();
    expect(rows).toHaveLength(4);
    expect(rows.map((row) => row.querySelector('.ucp-course-title')?.textContent)).toEqual([
      'أساسيات الصيدلة السريرية',
      'التعامل مع العملاء وذويهم',
      'سلامة الدواء وتخزينه',
      'مقدمة في علم الأدوية',
    ]);
    expect(rows.map((row) => row.querySelector('.sp-status')?.textContent)).toEqual([
      'مكتملة', 'مكتملة', 'قيد التنفيذ', 'لم تبدأ',
    ]);
    expect(rows[0].querySelector('.sp-performance-badge')?.textContent).toBe('91.5%');
    expect(rows[1].querySelector('.sp-performance-badge')?.textContent).toBe(`${(78.25).toFixed(1)}%`);
    expect(rows[2].querySelector('.sp-performance-pending')?.textContent).toBe('—');
    expect(rows[3].querySelector('.sp-performance-pending')?.textContent).toBe('—');
    expect(rows[1].querySelector('.ucp-hidden-tag')?.textContent).toBe('مخفي');
    expect(rows[0].querySelector('.ucp-hidden-tag')).toBeNull();

    expect(api.listAssignments).toHaveBeenCalledWith({ userId: 'u1', page: 1, pageSize: 100 });
    expect(rowButton(0).getAttribute('aria-expanded')).toBe('true');
  });

  it('fetches every page when the learner has more than 100 courses', async () => {
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.up-row')).toHaveLength(5));
    await openPanel(3);
    await waitFor(() => expect(panelRows()).toHaveLength(130));
    const calls = vi.mocked(api.listAssignments).mock.calls
      .map(([query]) => query)
      .filter((query) => query?.userId === 'u4');
    expect(calls).toEqual([
      { userId: 'u4', page: 1, pageSize: 100 },
      { userId: 'u4', page: 2, pageSize: 100 },
    ]);
  });

  it('shows an empty state for a learner with no assignments', async () => {
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.up-row')).toHaveLength(5));
    const panel = await openPanel(2);
    expect(panel.querySelector('.ucp-state strong')?.textContent).toBe('لا توجد كورسات مسندة');
    expect(panelRows()).toHaveLength(0);
  });

  it('shows an error state and recovers through retry', async () => {
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.up-row')).toHaveLength(5));
    const panel = await openPanel(4);
    expect(panel.querySelector('.ucp-state strong')?.textContent).toBe('تعذّر تحميل الكورسات');
    expect(panel.querySelector('.ucp-state p')?.textContent).toBe('خطأ مؤقت في الخادم — حاول مرة أخرى.');

    fireEvent.click(screen.getByText('إعادة المحاولة'));
    await waitFor(() => expect(panelRows()).toHaveLength(1));
    expect(panelRows()[0].querySelector('.sp-performance-badge')?.textContent).toBe('100.0%');
  });
});

describe('user courses panel dismissal', () => {
  it('closes on Escape and returns focus to the trigger', async () => {
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.up-row')).toHaveLength(5));
    await openPanel(0);
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(document.querySelector('.ucp-panel')).toBeNull());
    expect(document.activeElement).toBe(rowButton(0));
    expect(rowButton(0).getAttribute('aria-expanded')).toBe('false');
  });

  it('closes on outside click', async () => {
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.up-row')).toHaveLength(5));
    await openPanel(0);
    fireEvent.click(document.querySelector('.ucp-backdrop')!);
    await waitFor(() => expect(document.querySelector('.ucp-panel')).toBeNull());
  });

  it('closes via the header close button', async () => {
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.up-row')).toHaveLength(5));
    const panel = await openPanel(0);
    fireEvent.click(panel.querySelector('.ucp-close')!);
    await waitFor(() => expect(document.querySelector('.ucp-panel')).toBeNull());
  });

  it('toggles closed when the same trigger is clicked again', async () => {
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.up-row')).toHaveLength(5));
    await openPanel(0);
    fireEvent.click(rowButton(0));
    await waitFor(() => expect(document.querySelector('.ucp-panel')).toBeNull());
  });

  it('swaps content and keeps a single panel when another row is opened', async () => {
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.up-row')).toHaveLength(5));
    await openPanel(0);
    fireEvent.click(rowButton(1));
    await waitFor(() => expect(document.querySelector('.ucp-name')?.textContent).toBe('خالد محمود'));
    expect(document.querySelectorAll('.ucp-panel')).toHaveLength(1);
    expect(panelRows()).toHaveLength(2);
    expect(rowButton(0).getAttribute('aria-expanded')).toBe('false');
    expect(rowButton(1).getAttribute('aria-expanded')).toBe('true');
  });

  it('closes when switching to the requests tab', async () => {
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.up-row')).toHaveLength(5));
    await openPanel(0);
    fireEvent.click(screen.getByRole('tab', { name: /الطلبات/ }));
    await waitFor(() => expect(document.querySelector('.ucp-panel')).toBeNull());
  });

  it('closes when the anchor row leaves the DOM', async () => {
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.up-row')).toHaveLength(5));
    await openPanel(0);
    rowButton(0).remove();
    fireEvent(window, new Event('scroll'));
    await waitFor(() => expect(document.querySelector('.ucp-panel')).toBeNull());
  });
});

describe('user courses panel positioning', () => {
  function mockGeometry(panel: HTMLElement, button: HTMLButtonElement, rect: { top: number; bottom: number; left: number; right: number }, width = 400, height = 300, origin = { x: 0, y: 0 }) {
    Object.defineProperty(panel, 'offsetWidth', { value: width, configurable: true });
    Object.defineProperty(panel, 'offsetHeight', { value: height, configurable: true });
    vi.spyOn(panel, 'getBoundingClientRect').mockImplementation(() => {
      const left = (Number.parseFloat(panel.style.left) || 0) + origin.x;
      const top = (Number.parseFloat(panel.style.top) || 0) + origin.y;
      return {
        top, left, right: left + width, bottom: top + height,
        x: left, y: top, width, height, toJSON: () => ({}),
      } as DOMRect;
    });
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({
      ...rect,
      x: rect.left,
      y: rect.top,
      width: rect.right - rect.left,
      height: rect.bottom - rect.top,
      toJSON: () => ({}),
    } as DOMRect);
  }

  it('centers the panel in the viewport on desktop', async () => {
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.up-row')).toHaveLength(5));
    const panel = await openPanel(0);
    mockGeometry(panel, rowButton(0), { top: 200, bottom: 235, left: 300, right: 386 });
    fireEvent(window, new Event('resize'));
    await waitFor(() => {
      expect(panel.style.left).toBe('520px');
      expect(panel.style.top).toBe('300px');
      expect(panel.style.visibility).toBe('visible');
    });
  });

  it('anchors below the button, right-aligned and clamped on mobile', async () => {
    Object.defineProperty(document.documentElement, 'clientWidth', { value: 900, configurable: true });
    Object.defineProperty(document.documentElement, 'clientHeight', { value: 900, configurable: true });
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.up-row')).toHaveLength(5));
    const panel = await openPanel(0);
    mockGeometry(panel, rowButton(0), { top: 200, bottom: 235, left: 300, right: 386 });
    fireEvent(window, new Event('resize'));
    await waitFor(() => {
      expect(panel.style.top).toBe('243px');
      expect(panel.style.left).toBe('12px');
      expect(panel.style.visibility).toBe('visible');
    });
  });

  it('flips above the button on mobile when there is no room below', async () => {
    Object.defineProperty(document.documentElement, 'clientWidth', { value: 900, configurable: true });
    Object.defineProperty(document.documentElement, 'clientHeight', { value: 900, configurable: true });
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.up-row')).toHaveLength(5));
    const panel = await openPanel(0);
    mockGeometry(panel, rowButton(0), { top: 800, bottom: 835, left: 300, right: 386 });
    fireEvent(window, new Event('resize'));
    await waitFor(() => expect(panel.style.top).toBe('492px'));
  });

  it('stays on screen for a bottom-row anchor in a small viewport', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true });
    Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true, writable: true });
    Object.defineProperty(document.documentElement, 'clientWidth', { value: 390, configurable: true });
    Object.defineProperty(document.documentElement, 'clientHeight', { value: 844, configurable: true });
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.up-row')).toHaveLength(5));
    const panel = await openPanel(4);
    mockGeometry(panel, rowButton(4), { top: 780, bottom: 815, left: 20, right: 120 }, 366, 400);
    fireEvent(window, new Event('resize'));
    await waitFor(() => {
      const top = Number.parseFloat(panel.style.top);
      const left = Number.parseFloat(panel.style.left);
      expect(left).toBeGreaterThanOrEqual(12);
      expect(left + 366).toBeLessThanOrEqual(390 - 12 + 1);
      expect(top).toBeGreaterThanOrEqual(12);
      expect(top + 400).toBeLessThanOrEqual(844 - 12 + 1);
    });
  });

  it('clamps against the layout viewport when an RTL scrollbar shifts fixed origin', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true });
    Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true, writable: true });
    Object.defineProperty(document.documentElement, 'clientWidth', { value: 375, configurable: true });
    Object.defineProperty(document.documentElement, 'clientHeight', { value: 844, configurable: true });
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.up-row')).toHaveLength(5));
    const panel = await openPanel(0);
    mockGeometry(panel, rowButton(0), { top: 100, bottom: 135, left: 150, right: 249 }, 351, 400, { x: 15, y: 0 });
    fireEvent(window, new Event('resize'));
    await waitFor(() => {
      expect(panel.style.left).toBe('12px');
      const rect = panel.getBoundingClientRect();
      expect(rect.left).toBe(27);
      expect(rect.right).toBe(378);
      expect(rect.right).toBeLessThanOrEqual(390);
      expect(Number.parseFloat(panel.style.left) + 351).toBeLessThanOrEqual(375 - 12);
    });
  });
});