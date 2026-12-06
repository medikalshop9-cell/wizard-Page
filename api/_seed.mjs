// Existing, user-provided homepage content. No generated testimonials are seeded.
export const educatorVoices = [
  { id: 'voice-01-joyce', name: 'Joyce', role: 'Head Teacher · Divine Faith Academy', comment: 'Teachers need better tools to identify learning gaps, monitor individual performance and provide different levels of exercises without increasing their workload.' },
  { id: 'voice-02-mrs-adeolu', name: 'Mrs Adeolu', role: 'Head of School · Redeemers Schools', comment: "There is a disconnect between classroom learning and support at home. Parents also need simple ways to understand their children's academic progress." },
  { id: 'voice-03-gloria', name: 'Gloria', role: 'Teacher · Prime Gold Schools', comment: 'More practical, step-by-step learning approaches that help children understand basic concepts before moving to more advanced topics.' },
  { id: 'voice-04-lola', name: 'Lola', role: 'The Divine Stead Foundation', comment: 'I would want a free or subsidised option so that cost does not exclude the children who need it most.' },
];

export const educatorPost = {
  id: 'afrilearn-educator-voices',
  slug: 'voices-from-educators',
  title: 'Voices from educators',
  author: 'AfriLearn',
  summary: 'Educators on learning gaps, support at home, practical exercises and access.',
  content: educatorVoices.map(voice => `${voice.name} — ${voice.role}\n\n“${voice.comment}”`).join('\n\n'),
};

export const educatorMigration = 'existing-educator-voices-v1';
