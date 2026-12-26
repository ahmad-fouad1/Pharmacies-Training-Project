import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import StudentAssignment from '../src/pages/StudentAssignment';
import { api, ApiError } from '../src/services/api/client';
import type { StudentAssignmentDetail, SubmissionAttachment, SubmissionRecord } from '../src/types';

vi.mock('../src/services/api/client', () => {
  class MockApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.code = code;
    }
  }

  return {
    ApiError: MockApiError,
    api: {
      getMyAssignment: vi.fn(),
      listMyAssignmentQuestions: vi.fn(),
      getAssignmentSkippingPolicy: vi.fn(),
      startMyAssignment: vi.fn(),
      submitMyAssignment: vi.fn(),
      deleteMySubmissionAttachment: vi.fn(),
      markMyAssignmentVideoEnded: vi.fn(),
      completeMyAssignment: vi.fn(),
      answerMyAssignmentQuestion: vi.fn(),
    },
  };
});

function buildDetail(attachments: SubmissionAttachment[] = []): StudentAssignmentDetail {
  return {
    id: 'assign-1',
    courseId: 'course-1',
    course: {
      id: 'course-1',
      title: 'أساسيات الصيدلة السريرية',
      description: 'وصف الكورس',
      thumbnailUrl: null,
      videoUrl: '/lesson.mp4',
      videoDuration: 300,
      status: 'PUBLISHED',
    },
    durationDays: 7,
    startDate: '2026-12-20',
    dueDate: '2026-12-30',
    status: 'IN_PROGRESS',
    startedAt: '2026-12-20T10:00:00.000Z',
    completedAt: null,
    videoEndedAt: '2026-12-20T10:05:00.000Z',
    completedLate: false,
    overdue: false,
    performanceRate: null,
    skipping: 'ALLOWED',
    hidden: false,
    progress: {
      totalQuestions: 0,
      answeredQuestions: 0,
      correctAnswers: 0,
      byCheckpoint: [],
    },
    submission: {
      submitted: attachments.length > 0,
      status: attachments.length > 0 ? 'NOT_REVIEWED' : null,
      submittedAt: attachments.length > 0 ? '2026-12-20T10:06:00.000Z' : null,
      attachments,
      review: null,
    },
  };
}

function renderAssignment() {
  return render(
    <MemoryRouter initialEntries={['/me/assignments/assign-1']}>
      <Routes>
        <Route path="/me/assignments/:id" element={<StudentAssignment />} />
      </Routes>
    </MemoryRouter>,
  );
}

let storedAttachments: SubmissionAttachment[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  storedAttachments = [];

  vi.mocked(api.getMyAssignment).mockImplementation(async () => ({
    assignment: buildDetail(storedAttachments),
  }));
  vi.mocked(api.listMyAssignmentQuestions).mockResolvedValue({
    assignment: { id: 'assign-1', courseId: 'course-1', status: 'IN_PROGRESS' },
    questions: [],
  });
  vi.mocked(api.getAssignmentSkippingPolicy).mockResolvedValue({ skipping: 'ALLOWED' });
  vi.mocked(api.submitMyAssignment).mockImplementation(async (_id, incoming) => {
    const newItems: SubmissionAttachment[] = incoming.map((item, idx) => ({
      id: `att-${storedAttachments.length + idx + 1}`,
      type: item.type,
      fileName: item.fileName,
      mimeType: item.mimeType || (item.type === 'VOICE' ? 'audio/mp4' : 'image/png'),
      fileSizeBytes: item.file.size,
      durationSeconds: item.durationSeconds ?? null,
      createdAt: '2026-12-26T10:00:00.000Z',
    }));
    storedAttachments = [...storedAttachments, ...newItems];
    const submission: SubmissionRecord = {
      id: 'sub-1',
      userId: 'u-1',
      courseId: 'course-1',
      status: 'NOT_REVIEWED',
      submittedAt: '2026-12-26T10:00:00.000Z',
      attachments: storedAttachments,
      review: null,
    };
    return { submission };
  });
  vi.mocked(api.deleteMySubmissionAttachment).mockImplementation(async (_id, attachmentId) => {
    storedAttachments = storedAttachments.filter((item) => item.id !== attachmentId);
    if (storedAttachments.length === 0) return { submission: null };
    return {
      submission: {
        id: 'sub-1',
        userId: 'u-1',
        courseId: 'course-1',
        status: 'NOT_REVIEWED',
        submittedAt: '2026-12-26T10:01:00.000Z',
        attachments: storedAttachments,
        review: null,
      },
    };
  });
});

describe('StudentAssignment automatic file upload', () => {
  it('removes the manual submit-files button and auto-uploads selected images and audio immediately', async () => {
    renderAssignment();
    await waitFor(() => expect(screen.getByText('تسليم الدرس')).toBeTruthy());

    // Manual submit button is completely gone
    expect(document.querySelector('.sp-submit-button')).toBeNull();

    const fileInputs = document.querySelectorAll('input[type="file"]');
    const imageInput = fileInputs[0] as HTMLInputElement;
    const audioInput = fileInputs[1] as HTMLInputElement;

    const imageFile = new File([new Uint8Array(2048)], 'notes.png', { type: 'image/png' });
    fireEvent.change(imageInput, { target: { files: [imageFile] } });

    await waitFor(() => expect(api.submitMyAssignment).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText('notes.png')).toBeTruthy());
    expect(screen.getByText('الملفات المرفوعة (1)')).toBeTruthy();

    const mp3File = new File([new Uint8Array(4096)], 'summary.mp3', { type: 'audio/mpeg' });
    fireEvent.change(audioInput, { target: { files: [mp3File] } });

    await waitFor(() => expect(api.submitMyAssignment).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByText('summary.mp3')).toBeTruthy());
    expect(screen.getByText('الملفات المرفوعة (2)')).toBeTruthy();

    // All three completion checklist items should now be marked done
    const doneItems = document.querySelectorAll('.sp-finish-list li.is-done');
    expect(doneItems).toHaveLength(3);
  });

  it('keeps a failed upload recoverable for one-tap retry on transient network error, and discards permanent validation errors', async () => {
    vi.mocked(api.submitMyAssignment)
      .mockRejectedValueOnce(new TypeError('تعذّر الاتصال بالخادم.'))
      .mockImplementationOnce(async (_id, incoming) => {
        const created: SubmissionAttachment = {
          id: 'att-recovered',
          type: incoming[0].type,
          fileName: incoming[0].fileName,
          mimeType: 'image/png',
          fileSizeBytes: incoming[0].file.size,
          durationSeconds: null,
          createdAt: '2026-12-26T10:02:00.000Z',
        };
        storedAttachments = [created];
        return {
          submission: {
            id: 'sub-1',
            userId: 'u-1',
            courseId: 'course-1',
            status: 'NOT_REVIEWED',
            submittedAt: '2026-12-26T10:02:00.000Z',
            attachments: storedAttachments,
            review: null,
          },
        };
      })
      .mockRejectedValueOnce(new ApiError(400, 'INVALID_ATTACHMENT_CONTENT', 'صيغة الملف غير مدعومة.'));

    renderAssignment();
    await waitFor(() => expect(screen.getByText('تسليم الدرس')).toBeTruthy());

    const imageInput = document.querySelectorAll('input[type="file"]')[0] as HTMLInputElement;
    const photo = new File([new Uint8Array(1024)], 'retry-me.png', { type: 'image/png' });
    fireEvent.change(imageInput, { target: { files: [photo] } });

    // Network error leaves a failed draft row with a Retry button
    await waitFor(() => expect(document.querySelector('.sp-file-row.is-failed')).toBeTruthy());
    const retryBtn = screen.getByRole('button', { name: /إعادة رفع/ });
    fireEvent.click(retryBtn);

    await waitFor(() => expect(screen.getByText('الملفات المرفوعة (1)')).toBeTruthy());
    expect(document.querySelector('.sp-file-row.is-failed')).toBeNull();

    // Permanent content error clears the draft instead of leaving it stuck
    const badImage = new File([new Uint8Array(1024)], 'corrupt.png', { type: 'image/png' });
    fireEvent.change(imageInput, { target: { files: [badImage] } });
    await waitFor(() => expect(api.submitMyAssignment).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(document.querySelectorAll('.sp-draft-list li')).toHaveLength(0));
  });
});
