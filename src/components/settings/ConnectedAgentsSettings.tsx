'use client';

import { useState } from 'react';
import {
  AlertCircle,
  Bot,
  Check,
  Copy,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { MCP_SCOPE_PHOTOS, MCP_SCOPE_READ } from '@/lib/mcp/constants';
import { formatLocalizedDate, interpolate } from '@/lib/i18n/locales';
import type { ConnectedAgent } from '@/lib/mcp/scopes';
import { useI18n } from '@/components/i18n/I18nProvider';

export interface ConnectedAgentsSettingsProps {
  mcpEndpointUrl: string;
  initialAgents: ConnectedAgent[];
}

type PromptPresetKey = 'program' | 'adjust' | 'compare';
type ClientTabKey = 'muse' | 'claude' | 'inspector';

export function ConnectedAgentsSettings({
  mcpEndpointUrl,
  initialAgents,
}: ConnectedAgentsSettingsProps) {
  const { locale, messages } = useI18n();
  const [agents, setAgents] = useState<ConnectedAgent[]>(initialAgents);
  const [copiedTarget, setCopiedTarget] = useState<'url' | 'prompt' | null>(null);
  const [activePrompt, setActivePrompt] = useState<PromptPresetKey>('program');
  const [activeClientTab, setActiveClientTab] = useState<ClientTabKey>('muse');
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const promptPresets: Record<PromptPresetKey, { label: string; text: string }> = {
    program: {
      label: messages.settings.prompts.programLabel,
      text: interpolate(messages.settings.prompts.programText, { url: mcpEndpointUrl }),
    },
    adjust: {
      label: messages.settings.prompts.adjustLabel,
      text: interpolate(messages.settings.prompts.adjustText, { url: mcpEndpointUrl }),
    },
    compare: {
      label: messages.settings.prompts.compareLabel,
      text: interpolate(messages.settings.prompts.compareText, { url: mcpEndpointUrl }),
    },
  };

  const clientTabs: Record<ClientTabKey, { label: string; steps: readonly string[] }> = {
    muse: {
      label: messages.settings.clientTabs.museLabel,
      steps: messages.settings.clientTabs.museSteps.map((s) =>
        interpolate(s, { url: mcpEndpointUrl }),
      ),
    },
    claude: {
      label: messages.settings.clientTabs.claudeLabel,
      steps: messages.settings.clientTabs.claudeSteps.map((s) =>
        interpolate(s, { url: mcpEndpointUrl }),
      ),
    },
    inspector: {
      label: messages.settings.clientTabs.inspectorLabel,
      steps: messages.settings.clientTabs.inspectorSteps.map((s) =>
        interpolate(s, { url: mcpEndpointUrl }),
      ),
    },
  };

  async function handleCopy(text: string, target: 'url' | 'prompt') {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
    setCopiedTarget(target);
    window.setTimeout(() => {
      setCopiedTarget((prev) => (prev === target ? null : prev));
    }, 1600);
  }

  async function handleRevoke(consentId: string) {
    if (revokingId) return;
    setErrorMessage(null);
    setRevokingId(consentId);
    try {
      const response = await fetch(
        `/api/mcp/agents?consentId=${encodeURIComponent(consentId)}`,
        { method: 'DELETE' },
      );
      if (!response.ok) {
        setErrorMessage(messages.settings.revokeError);
        return;
      }
      setAgents((prev) => prev.filter((item) => item.consentId !== consentId));
    } catch {
      setErrorMessage(messages.settings.revokeError);
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Page Heading */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
            {messages.settings.heading}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[#64748B]">{messages.settings.subtitle}</p>
        </div>
        <span className="inline-flex items-center gap-1.5 self-start rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
          <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
          {messages.settings.readOnlyBadge}
        </span>
      </div>

      {/* Connect Card */}
      <section className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-6 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
            <h2 className="text-base font-semibold text-[#0F172A]">
              {messages.settings.connectHeading}
            </h2>
          </div>
          <span className="text-xs font-medium text-[#64748B]">
            {messages.settings.connectHint}
          </span>
        </div>

        {/* Step 1: MCP URL */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold uppercase tracking-wide text-[#0F172A]">
            {messages.settings.endpointLabel}
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div
              dir="ltr"
              className="flex-1 overflow-x-auto rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 font-mono text-xs text-[#0F172A]"
            >
              {mcpEndpointUrl}
            </div>
            <button
              type="button"
              onClick={() => handleCopy(mcpEndpointUrl, 'url')}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2.5 text-xs font-semibold text-[#FFFFFF] shadow-xs transition-colors hover:bg-slate-800"
            >
              {copiedTarget === 'url' ? (
                <Check className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {copiedTarget === 'url' ? messages.settings.copied : messages.settings.copyUrl}
            </button>
          </div>
          <p className="text-xs text-[#64748B]">{messages.settings.endpointNote}</p>
        </div>

        {/* Step 2: Program-building Starter Prompts */}
        <div className="space-y-2.5 border-t border-[#E2E8F0] pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#0F172A]">
              <Sparkles className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
              {messages.settings.promptLabel}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {(['program', 'adjust', 'compare'] as const).map((key) => {
                const active = activePrompt === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActivePrompt(key)}
                    className={
                      active
                        ? 'rounded-md border border-[#0F172A] bg-[#0F172A] px-2.5 py-1 text-xs font-semibold text-[#FFFFFF]'
                        : 'rounded-md border border-[#CBD5E1] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#475569] hover:bg-[#F8FAFC]'
                    }
                  >
                    {promptPresets[key].label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 sm:flex-row sm:items-center">
            <p className="text-xs leading-relaxed text-[#0F172A]">
              {promptPresets[activePrompt].text}
            </p>
            <button
              type="button"
              onClick={() => handleCopy(promptPresets[activePrompt].text, 'prompt')}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#F1F5F9]"
            >
              {copiedTarget === 'prompt' ? (
                <Check className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
              )}
              {copiedTarget === 'prompt' ? messages.settings.copied : messages.settings.copyPrompt}
            </button>
          </div>
        </div>

        {/* Client Setup Tabs */}
        <div className="space-y-2.5 border-t border-[#E2E8F0] pt-5">
          <div className="flex flex-wrap gap-1.5">
            {(['muse', 'claude', 'inspector'] as const).map((key) => {
              const active = activeClientTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveClientTab(key)}
                  className={
                    active
                      ? 'rounded-lg border border-[#0F172A] bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-[#FFFFFF]'
                      : 'rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#475569] hover:bg-[#F8FAFC]'
                  }
                >
                  {clientTabs[key].label}
                </button>
              );
            })}
          </div>
          <div className="space-y-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs text-[#334155]">
            {clientTabs[activeClientTab].steps.map((step, index) => (
              <p key={index}>{step}</p>
            ))}
          </div>
        </div>
      </section>

      {/* Connected Agents List */}
      <section className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-6 shadow-xs space-y-4">
        <div>
          <h2 className="text-base font-semibold text-[#0F172A]">
            {messages.settings.connectedHeading}
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B]">{messages.settings.connectedSubtitle}</p>
        </div>

        {errorMessage ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/90 px-3.5 py-3 text-sm text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        {agents.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-6 text-center text-sm text-[#64748B]">
            {messages.settings.connectedEmpty}
          </div>
        ) : (
          <ul
            aria-label={messages.settings.connectedHeading}
            className="divide-y divide-[#E2E8F0]"
          >
            {agents.map((agent) => {
              const hasPhotos = agent.scopes.includes(MCP_SCOPE_PHOTOS);
              const hasRead = agent.scopes.includes(MCP_SCOPE_READ);
              const isRevoking = revokingId === agent.consentId;

              return (
                <li
                  key={agent.consentId}
                  className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-1 last:pb-1"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#0F172A]">
                        {agent.clientName}
                      </span>
                      {hasRead ? (
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                          {messages.settings.scopeReadBadge}
                        </span>
                      ) : null}
                      {hasPhotos ? (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                          {messages.settings.scopePhotosBadge}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-[#64748B]">
                      {interpolate(messages.settings.connectedSince, {
                        date: formatLocalizedDate(agent.updatedAt || agent.createdAt, locale),
                      })}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRevoke(agent.consentId)}
                    disabled={isRevoking || revokingId !== null}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {isRevoking
                      ? messages.settings.revokingButton
                      : messages.settings.revokeButton}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <footer className="border-t border-[#E2E8F0] pt-5 text-center text-xs text-[#64748B]">
        {messages.settings.disclaimer}
      </footer>
    </div>
  );
}
