import type { QuickAnswer } from '@/lib/chat-client';

// Quick responses for common FAQ questions (instant, no API call). Order matters: more specific first.
// Only add "contact" keywords when user is clearly asking how to reach Shikshaq support.
export const QUICK_RESPONSES: QuickAnswer[] = [
  {
    keywords: ['pay through shikshaq', 'pay shikshaq', 'payment to shikshaq', 'where does payment go', 'commission', 'who do i pay'],
    response: 'All payments are made directly to the teacher. Shikshaq does not handle payments and takes zero commission. Fees are decided between you and the teacher.',
  },
  {
    keywords: ['free', 'cost', 'price', 'charge', 'platform fee', 'hidden fee'],
    response: 'Yes! Shikshaq is completely free for students and parents. There are no platform charges or hidden fees. You only pay tuition fees directly to the teacher.',
  },
  {
    keywords: ['which city', 'which cities', 'which localities', 'where does shikshaq', 'kolkata only', 'other cities'],
    response: 'Shikshaq currently operates only in Kolkata and covers most major localities. Expansion to other cities is planned for the future.',
  },
  {
    keywords: ['which class', 'which classes', 'which grade', 'which grades', 'which board', 'which boards', 'what boards', 'boards do you', 'boards supported', 'support icse', 'support isc', 'support cbse', 'support ib', 'support igcse', 'support state board'],
    response: 'Shikshaq supports Classes 1-12, UG, and PG. Boards supported: ICSE/ISC, CBSE, IB, IGCSE, and State Boards.',
  },
  {
    keywords: ['how do i find', 'how to find tutor', 'find right tutor', 'choose tutor'],
    response: 'Use filters for subject, class, board, and locality. Compare profiles, experience, and student reviews. You can contact multiple teachers to find the best match.',
  },
  {
    keywords: ['how do i contact a teacher', 'contact teacher', 'message teacher', 'reach teacher'],
    response: 'Open a teacher\'s profile and tap Message on WhatsApp. Browsing needs no account; messaging a teacher needs a free sign-in.',
  },
  {
    keywords: ['what is shikshaq', 'what is shikshaq and how', 'about shikshaq', 'tell me about shikshaq'],
    response: 'Shikshaq helps students and parents discover tuition teachers in Kolkata. You browse profiles, compare experience and reviews, and contact teachers directly to start classes.',
  },
  {
    keywords: ['verified', 'verification', 'verified badge', 'teachers checked', 'tutors checked', 'background check', 'background checks'],
    response: 'A person on our team reads every application before a teacher is listed. We do not collect ID or degree certificates, so please ask the teacher about these before the first class. A Verified badge appears only where we have checked more than that.',
  },
  {
    keywords: ['reviews real', 'are reviews', 'reviews genuine', 'teacher reviews'],
    response: 'Reviews are from genuine student or parent experiences. Teachers cannot remove reviews; they help keep things transparent.',
  },
  {
    keywords: ['account', 'sign up', 'create account', 'do i need account'],
    response: 'You can browse every teacher without an account. To message a teacher you sign in first, which is free and takes a moment.',
  },
  {
    keywords: ['who is shikshaq for', 'shikshaq for'],
    response: 'Shikshaq is for students and parents looking for reliable tutors across subjects, grades, boards, and exams.',
  },
  {
    keywords: ['negotiate fee', 'negotiate fees', 'trial class', 'demo class'],
    response: 'Fees and arrangements are agreed between you and the teacher. Trial or demo classes depend on the teacher, ask them when you contact.',
  },
  {
    keywords: ['responsibility', 'liable', 'shikshaq responsible', 'dispute', 'payment dispute'],
    response: 'Shikshaq is a discovery platform and does not take responsibility for teaching quality, payments, or disputes. All arrangements are between you and the teacher.',
  },
  {
    keywords: ['teacher not responding', 'teacher didn\'t reply', 'no response from teacher'],
    response: 'You can contact Team Shikshaq via Contact Us. We\'ll try to reach the teacher on your behalf within 48 hours.',
  },
  {
    keywords: ['change tutor', 'switch tutor', 'another tutor'],
    response: 'Yes. You can contact another tutor anytime, there\'s no commitment to stay with one teacher.',
  },
  {
    keywords: ['phone number safe', 'data safe', 'personal data', 'privacy'],
    response: 'Yes. Shikshaq doesn\'t sell or share your personal info. Only the teacher you contact sees your details.',
  },
  {
    keywords: ['what is on profile', 'teacher profile', 'profile shows'],
    response: 'Profiles show subjects, classes, boards, experience, locations, teaching mode (online/home), fees if provided, and student reviews.',
  },
  {
    keywords: ['online class', 'online classes', 'zoom', 'google meet'],
    response: 'Teachers usually use Zoom, Google Meet, or WhatsApp video. You need a stable connection, camera/mic, and a quiet space. Confirm the platform with the teacher.',
  },
  {
    keywords: ['group class', 'one to one', 'one-on-one', 'batch'],
    response: 'It depends on the teacher: some do group batches, others one-to-one. Ask when you contact them.',
  },
  {
    keywords: ['recommend a tutor', 'assign a tutor', 'suggest a tutor', 'shikshaq recommend'],
    response: 'Shikshaq doesn\'t assign or recommend one tutor. You browse profiles and choose teachers based on your preferences and reviews. You can contact multiple teachers to compare.',
  },
  {
    keywords: ['guarantee', 'improvement in marks', 'improve marks', 'results guaranteed'],
    response: 'Shikshaq doesn\'t guarantee marks or results. Academic performance depends on student effort, teacher compatibility, and regular practice.',
  },
  {
    keywords: ['trial class', 'demo before', 'try before finalising'],
    response: 'A trial class is a good idea to evaluate teaching style and comfort. Availability depends on the teacher, ask when you contact them.',
  },
  {
    keywords: ['stop classes', 'discontinue', 'leave tutor', 'not satisfied'],
    response: 'Yes. You can stop or change anytime. Continuation depends on mutual agreement between you and the teacher.',
  },
  {
    keywords: ['refund', 'refunds', 'shikshaq handle refund'],
    response: 'Shikshaq doesn\'t handle payments or refunds. Refund discussions are between you and the teacher since you pay them directly.',
  },
  {
    keywords: ['weekend class', 'weekend only', 'schedule change'],
    response: 'Scheduling (including weekend-only or timing changes) is decided directly between you and the teacher. Confirm with them.',
  },
  {
    keywords: ['first time', 'never had tuition', 'where to start'],
    response: 'Browse tutors for your class and subject, shortlist a few, speak to them, and try an initial class before deciding. You can compare 2-4 teachers.',
  },
  {
    keywords: ['how to contact you', 'contact shikshaq', 'whatsapp number', 'support number', 'reach you', 'customer support', 'contact support', 'your email', 'your whatsapp'],
    response: 'You can reach Team Shikshaq via WhatsApp at +91 8240980312 or email at ngo.aquaterra@gmail.com. We aim to respond within 48 hours.',
  },
];
