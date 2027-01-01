// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { NextRequest } from 'next/server';
import { I18nProvider } from '@/components/i18n/I18nProvider';
import { ConnectedAgentsSettings } from '../ConnectedAgentsSettings';
import { config as proxyConfig, proxy } from '@/proxy';

const writeTextMock = vi.fn();
const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  writeTextMock.mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: writeTextMock },
    configurable: true,
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ConnectedAgentsSettings', () => {
  it('displays MCP URL, copies URL and program-building starter prompts, switches client tabs, and revokes connected agents', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ revoked: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const { getByText, getByRole, queryByText } = render(
      <I18nProvider initialLocale="en">
        <ConnectedAgentsSettings
          mcpEndpointUrl="https://posture.app/api/mcp"
          initialAgents={[
            {
              consentId: 'consent-1',
              clientId: 'client-muse',
              clientName: 'Muse AI',
              clientUri: 'https://muse.example.com',
              clientIcon: null,
              scopes: ['posture:read', 'offline_access'],
              createdAt: '2027-01-01T12:00:00.000Z',
              updatedAt: '2027-01-01T12:00:00.000Z',
            },
            {
              consentId: 'consent-2',
              clientId: 'client-inspector',
              clientName: 'MCP Inspector',
              clientUri: null,
              clientIcon: null,
              scopes: ['posture:read', 'posture:photos'],
              createdAt: '2026-12-29T12:00:00.000Z',
              updatedAt: '2026-12-29T12:00:00.000Z',
            },
          ]}
        />
      </I18nProvider>,
    );

    expect(getByText('https://posture.app/api/mcp')).toBeTruthy();

    fireEvent.click(getByRole('button', { name: /Copy MCP URL/i }));
    expect(writeTextMock).toHaveBeenCalledWith('https://posture.app/api/mcp');

    // Default starter prompt is focused on building a corrective program
    expect(getByText(/personalized weekly corrective exercise and mobility program/i)).toBeTruthy();
    fireEvent.click(getByRole('button', { name: /Copy Prompt/i }));
    expect(writeTextMock).toHaveBeenLastCalledWith(
      expect.stringContaining('https://posture.app/api/mcp'),
    );

    // Switch prompt & client tabs
    fireEvent.click(getByRole('button', { name: /Track & adjust program/i }));
    expect(getByText(/adjust my corrective posture program/i)).toBeTruthy();

    fireEvent.click(getByRole('button', { name: /MCP Inspector/i }));
    expect(getByText(/npx @modelcontextprotocol\/inspector/i)).toBeTruthy();

    // Connected agents list + scope badges
    const agentsList = getByRole('list', { name: /Connected Agents/i });
    expect(agentsList.textContent).toContain('Muse AI');
    expect(agentsList.textContent).toContain('MCP Inspector');
    expect(agentsList.textContent).toContain('Photos & landmarks');

    // Revoke first agent
    const revokeButtons = agentsList.querySelectorAll('button');
    expect(revokeButtons.length).toBe(2);
    fireEvent.click(revokeButtons[0]);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/mcp/agents?consentId=consent-1', {
        method: 'DELETE',
      });
    });

    await waitFor(() => {
      expect(queryByText('Muse AI')).toBeNull();
    });
    expect(agentsList.textContent).toContain('MCP Inspector');
  });

  it('protects /settings in proxy matcher and redirects unauthenticated requests to /login', () => {
    expect(proxyConfig.matcher).toContain('/settings');
    const req = new NextRequest('http://localhost:3000/settings');
    const res = proxy(req);
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('http://localhost:3000/login?next=%2Fsettings');
  });
});
