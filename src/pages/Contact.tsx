import { useEffect, useState } from 'react';
import { GraduationCap, FileText, Users, ShieldAlert, Copy, Check } from 'lucide-react';
import { useChromeConfig } from '@/components/layout/AppShell';
import { BentoStack, BentoPanel } from '@/components/layout/PageContainer';
import { AnnotatedStatement, AnnotatedHighlight } from '@/components/marketing/annotated-statement';
import { NumberedHeading } from '@/components/ui/numbered-heading';
import { Field, FieldInput, FieldTextarea, useBlurValidation } from '@/components/ui/field';
import { Button } from '@/components/ui/button';
import { WhatsAppIcon } from '@/components/BrandIcons';
import { usePageMeta } from '@/hooks/usePageMeta';
import { ROUTE_META } from '@/content/route-meta';
import { getWhatsAppLink } from '@/utils/whatsapp';
import { EyesPanel } from '@/components/home/EyesPanel';
import { useSentenceBuilder } from '@/hooks/useSentenceBuilder';
import { CONTACT_REASON_LABEL, contactProblem, replyBy, sendContactMessage, type ContactReason } from '@/lib/contact-messages-api';
import {
  CONTACT_EMAIL,
  clearContactDraft,
  composeMailto,
  composePlainMessage,
  readContactDraft,
  saveContactDraft,
} from '@/lib/contact-draft';

// S22 — new route. Same annotation device as About (C-058) so the two pages
// read as a pair (changelog C-059): a statement + rising dome, tilted pills,
// an orange band with the direct contact details, then a reason-first form.
//
// The form sends (2 Jan 2027): the message goes to contact_messages and waits on
// Admin, System, Messages until someone has answered it. "Sent" shows only after
// the database has said yes. If it cannot be sent, the message stays on the page
// and can go by email (the address below) or WhatsApp instead.
//
// DO NOT change this address to hello@shikshaq.in, hello@shikshaq.com,
// join.shikshaq@gmail.com, or support@shikshaq.com. Every one of those
// appeared somewhere in this codebase at some point (including in this exact
// file) and got consolidated here on the OWNER'S EXPLICIT confirmation mid-
// session: "ngo.aquaterra@gmail.com is the real email ID." The design
// handoff's contact-01-mobile.png export shows hello@shikshaq.in — that PNG
// predates the correction and is wrong for this one specific fact. A design
// export is not authoritative over the person who owns the inbox.
const REASONS = [
  { id: 'teacher', icon: GraduationCap },
  { id: 'paper', icon: FileText },
  { id: 'list', icon: Users },
  { id: 'wrong', icon: ShieldAlert },
] as const satisfies readonly { id: ContactReason; icon: unknown }[];

export default function Contact() {
  // Handoff CT-001: this route renders its own eyes panel, replacing
  // AppShell's default pre-footer.
  useChromeConfig({ preFooter: 'none' });
  const {
    builderMode, setBuilderMode, slots: builderSlots, onSlotChange: handleSlotChange, onSubmit: handleBuilderSubmit,
  } = useSentenceBuilder();

  usePageMeta(ROUTE_META.contact.title, ROUTE_META.contact.description);

  // Handoff CT-003: one topic is always selected (defaults to the first) —
  // the form used to stay hidden until a reason was picked.
  // What was typed is kept in this tab until it is sent, so a reload or a lost connection never loses it.
  const [saved] = useState(() => readContactDraft());
  const [reason, setReason] = useState<ContactReason>(
    () => REASONS.find((r) => r.id === saved?.reason)?.id ?? REASONS[0].id,
  );
  const [name, setName] = useState(saved?.name ?? '');
  const [contact, setContact] = useState(saved?.contact ?? '');
  const [message, setMessage] = useState(saved?.message ?? '');
  const [sending, setSending] = useState(false);
  /** The number or email we will reply to, once the message has arrived. */
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ why: string | null } | null>(null);
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');

  useEffect(() => {
    saveContactDraft({ reason, name, contact, message });
  }, [reason, name, contact, message]);

  const nameField = useBlurValidation(name, (v) => (v.trim() ? undefined : 'Tell us your name'));
  const contactField = useBlurValidation(contact, contactProblem);
  const messageField = useBlurValidation(message, (v) => (v.trim() ? undefined : 'What do you need?'));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    nameField.onBlur();
    contactField.onBlur();
    messageField.onBlur();
    if (!nameField.isValid || !contactField.isValid || !messageField.isValid) return;

    setSending(true);
    setFailed(null);
    setSentTo(null);
    setCopied('no');
    const result = await sendContactMessage({ reason, name, contact, message });
    setSending(false);
    if (result.ok === false) {
      setFailed({ why: result.why });
      return;
    }
    // Name and number stay for a second message; the sent words go, so they are not sent twice.
    setSentTo(contact.trim());
    setMessage('');
    messageField.reset();
    clearContactDraft();
  };

  const copyMessage = async () => {
    try {
      await navigator.clipboard.writeText(composePlainMessage(CONTACT_REASON_LABEL[reason], { name, contact, message }));
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
  };

  const statement = (
    <>
      <span className="block">Tell us what</span>{' '}
      <span className="block">you need. <AnnotatedHighlight tone="block-dark">We reply.</AnnotatedHighlight></span>
    </>
  );

  return (
    <div className="min-h-screen bg-background">
      <main>
        <BentoStack>
          {/* Handoff CT-002: the annotated statement, now inside a bone header panel. */}
          <BentoPanel fill="card" edge="top" className="px-[22px] pt-[14px] pb-[26px]">
            <AnnotatedStatement
              statement={statement}
              align="left"
              statementClassName="text-[36px] leading-[1.05] tracking-[-0.05em]"
              // Side by side the two tags are wider than the smallest phones, so there they sit one above the other.
              className="mt-5 [@media(max-width:359px)]:pb-[92px]"
              pills={[
                { label: 'a real person replies', anchor: 'bottom-left', tone: 'brand', tilt: -9, dot: false, className: '[@media(max-width:359px)]:mb-11' },
                { label: 'same day, usually', anchor: 'bottom-right', tone: 'bone', tilt: 7, dot: false },
              ]}
            />
          </BentoPanel>

          {/* Handoff CT-003: topic picker — the reason a message arrives now
              travels with it, so a takedown
              request and a tutoring question no longer look identical. */}
          <BentoPanel fill="card" className="p-[22px]">
            <span id="contact-reason-label" className="text-[12px] font-bold uppercase tracking-[0.04em] text-warm-label">
              What is it about
            </span>
            {/* Same "flex-col stack never got a desktop treatment" gap as
                Index.tsx's board pills: at 1280px each button stretched to
                the full ~680px panel width with nothing to constrain it. */}
            <div role="group" aria-labelledby="contact-reason-label" className="mt-3 flex flex-col gap-2 lg:grid lg:grid-cols-2">
              {REASONS.map((r) => {
                const on = reason === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setReason(r.id)}
                    aria-pressed={on}
                    className={`flex h-[52px] items-center gap-2.5 rounded-[18px] px-4 text-[15px] transition-colors duration-tap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
                      on ? 'bg-panel font-bold text-background' : 'bg-muted font-semibold text-foreground'
                    }`}
                  >
                    <r.icon className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
                    {CONTACT_REASON_LABEL[r.id]}
                  </button>
                );
              })}
            </div>
          </BentoPanel>

          {/* Handoff CT-004: the form itself — same four fields, same handler. */}
          <BentoPanel fill="card" className="p-[22px]">
            <NumberedHeading
              line1="Send us a note"
              ordinal="01"
              line2="four fields, no login"
              size="compact"
            />

            <p className="mt-3 text-[14px] text-warm-secondary" data-testid="contact-how">
              Tell us what you need. We reply on WhatsApp or by email, usually the same day. You can also write to{' '}
              <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-brand-blue underline underline-offset-2">
                {CONTACT_EMAIL}
              </a>
              .
            </p>

            <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-[14px]">
              <div className="grid gap-[14px] sm:grid-cols-2">
                <Field label="Your name" error={nameField.error} required>
                  {(cp) => (
                    <FieldInput
                      {...cp}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      onBlur={nameField.onBlur}
                      autoComplete="name"
                      placeholder="Priya Sharma"
                    />
                  )}
                </Field>
                <Field label="WhatsApp number or email" error={contactField.error} required>
                  {(cp) => (
                    <FieldInput
                      {...cp}
                      value={contact}
                      onChange={(e) => setContact(e.target.value)}
                      onBlur={contactField.onBlur}
                      placeholder="+91 …"
                    />
                  )}
                </Field>
              </div>

              <Field label="What do you need?" error={messageField.error} required>
                {(cp) => (
                  <FieldTextarea
                    {...cp}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    onBlur={messageField.onBlur}
                    placeholder="Class 10 ICSE Maths, somewhere near Ballygunge, evenings after 6…"
                  />
                )}
              </Field>

              <Button type="submit" variant="primary" size={52} busy={sending} disabled={sending} className="font-extrabold">
                {sending ? 'Sending...' : 'Send'}
              </Button>
              {sentTo ? (
                <div role="status" className="flex items-center gap-3 rounded-[16px] bg-mint p-4 text-[15px] text-foreground" data-testid="contact-sent">
                  <span className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-panel text-background">
                    <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />
                  </span>
                  <p className="min-w-0 break-words">
                    <span className="font-bold">Sent.</span> We will reply to <span className="inline-block max-w-full break-words">{sentTo}</span> {replyBy(sentTo)}.
                  </p>
                </div>
              ) : null}
              {failed ? (
                <div role="alert" className="rounded-[16px] bg-brand-subtle p-4 text-body-secondary text-brand-deep" data-testid="contact-failed">
                  <p className="font-bold">{failed.why ?? 'It did not send. Your message is still here.'}</p>
                  {failed.why ? null : <p className="mt-1">Check your connection and press Send again, or send it another way:</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                    <a
                      href={getWhatsAppLink('8240980312')}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-1.5 font-semibold underline underline-offset-2"
                    >
                      <WhatsAppIcon className="h-4 w-4" />
                      WhatsApp us
                    </a>
                    <a
                      href={composeMailto(CONTACT_REASON_LABEL[reason], { name, contact, message })}
                      className="inline-flex min-h-11 items-center font-semibold underline underline-offset-2"
                    >
                      Email it
                    </a>
                    <button type="button" onClick={copyMessage} className="inline-flex min-h-11 items-center gap-1.5 font-semibold underline underline-offset-2">
                      {copied === 'yes' ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
                      {copied === 'yes' ? 'Copied' : copied === 'failed' ? 'Could not copy, select the text above' : 'Copy my message'}
                    </button>
                  </div>
                </div>
              ) : null}
              <span className="text-[13px] leading-[1.55] text-warm-label">
                This goes to the people who run Shikshaq. No newsletter, and we never pass your number to a teacher without asking.
              </span>
            </form>
          </BentoPanel>

          {/* Handoff CT-005: the real published WhatsApp number, or nothing. */}
          <BentoPanel fill="mint" className="px-[22px] py-[18px]">
            <a
              href={getWhatsAppLink('8240980312')}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-[14px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <span className="flex h-11 w-11 flex-none items-center justify-center rounded-full bg-whatsapp">
                <WhatsAppIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[16px] font-bold text-[#24603D] dark:text-[#9FD8B5]">or just WhatsApp</p>
                <p className="mt-0.5 text-[14px] text-[#3E6F53] dark:text-[#B3CDBD]">+91 82409 80312</p>
              </div>
            </a>
          </BentoPanel>

          {/* Shared tail. */}
          <EyesPanel
            mode={builderMode}
            onModeChange={setBuilderMode}
            heading={(
              <>
                Still deciding? <span className="font-extrabold">We&rsquo;re watching out for you.</span>
              </>
            )}
            subline="Fill in the blanks and we'll take you straight there."
            slots={builderSlots}
            onSlotChange={handleSlotChange}
            onSubmit={handleBuilderSubmit}
          />
        </BentoStack>
      </main>
    </div>
  );
}
