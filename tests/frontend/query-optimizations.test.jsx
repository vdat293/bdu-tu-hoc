import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const notifMocks = vi.hoisted(() => ({
  getNotifications: vi.fn(() => Promise.resolve([])),
  getUnreadCount: vi.fn(() => Promise.resolve(2)),
  markAllNotificationsRead: vi.fn(() => Promise.resolve({})),
  markNotificationRead: vi.fn(() => Promise.resolve({}))
}));

vi.mock('../../frontend/src/app/providers.jsx', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useAuth: () => ({ token: 'tok-1', user: { mssv: '24050001', name: 'Test' } }),
    useRealtimeStatus: () => 'ready',
    useToasts: () => ({ notify: vi.fn() })
  };
});

vi.mock('../../frontend/src/api/notifications.js', () => notifMocks);
vi.mock('../../frontend/src/components/notifications/ReminderSettings.jsx', () => ({
  default: () => null
}));

import { syncRealtimeCache } from '../../frontend/src/app/providers.jsx';
import NotificationBell from '../../frontend/src/components/notifications/NotificationBell.jsx';

describe('frontend query optimizations', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('patches like_count in-place on community.reaction.updated without invalidating feed or clobbering is_liked', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');

    client.setQueryData(['confession', '24050001', 'all'], {
      posts: [
        { id: '101', title: 'Confession A', like_count: 4, is_liked: true },
        { id: '102', title: 'Confession B', like_count: 1, is_liked: false }
      ]
    });
    client.setQueryData(['course-posts', '24050001', 'INF1003'], {
      posts: [{ id: '201', title: 'Course Post', like_count: 2, is_liked: true }]
    });
    client.setQueryData(['clan', '24050001', '9', 'posts', 'all'], {
      posts: [{ id: '301', title: 'Clan Post', like_count: 7, is_liked: false }]
    });

    await syncRealtimeCache(client, {
      type: 'community.reaction.updated',
      data: { scope: 'school', postId: '101', likeCount: 5 }
    });
    await syncRealtimeCache(client, {
      type: 'community.reaction.updated',
      data: { scope: 'course', courseCode: 'INF1003', postId: '201', likeCount: 9 }
    });
    await syncRealtimeCache(client, {
      type: 'community.reaction.updated',
      data: { scope: 'clan', scopeId: '9', postId: '301', likeCount: 11 }
    });

    expect(invalidateSpy).not.toHaveBeenCalled();

    const forum = client.getQueryData(['confession', '24050001', 'all']);
    expect(forum.posts[0]).toMatchObject({ id: '101', like_count: 5, is_liked: true });
    expect(forum.posts[1]).toMatchObject({ id: '102', like_count: 1, is_liked: false });

    const course = client.getQueryData(['course-posts', '24050001', 'INF1003']);
    expect(course.posts[0]).toMatchObject({ id: '201', like_count: 9, is_liked: true });

    const clan = client.getQueryData(['clan', '24050001', '9', 'posts', 'all']);
    expect(clan.posts[0]).toMatchObject({ id: '301', like_count: 11, is_liked: false });

    client.clear();
  });

  it('defers NotificationBell full list fetch until the dropdown is opened', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <NotificationBell />
        </QueryClientProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(notifMocks.getUnreadCount).toHaveBeenCalledTimes(1));
    expect(notifMocks.getNotifications).not.toHaveBeenCalled();

    const trigger = screen.getByRole('button', { name: /thông báo/i });
    fireEvent.click(trigger);

    await waitFor(() => expect(notifMocks.getNotifications).toHaveBeenCalledTimes(1));
    client.clear();
  });
});
