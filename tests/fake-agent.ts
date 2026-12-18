export const turns: { user: string; threadId: string; text: string; language: string }[] = [];

export async function runTurn(input: { user: { id: string; name: string }; threadId: string; text: string; language: 'ar' | 'en' }) {
  turns.push({ user: input.user.id, threadId: input.threadId, text: input.text, language: input.language });
  return {
    reply:
      input.language === 'ar'
        ? 'تمام يا قمر، حفظت إن مشروعك الجاي restaurant system. هفضل معاكي خطوة بخطوة.'
        : 'Saved it. Your next project is a restaurant system, and I will stay with you step by step.',
    trace: [],
  };
}
