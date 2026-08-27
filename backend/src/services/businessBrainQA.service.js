const { BusinessBrainAnswer } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const aiProvider = require('./ai');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

// The 7 questions this step is explicitly meant to answer. Kept as a fixed
// list with stable keys so each has one cached answer that gets overwritten
// on regenerate, rather than piling up duplicate rows.
const STANDARD_QUESTIONS = [
  { key: 'sells', question: 'What does this company sell?' },
  { key: 'targetCustomer', question: 'Who is the target customer?' },
  { key: 'differentiation', question: 'What makes the company different?' },
  { key: 'strongestProducts', question: 'What are the strongest products?' },
  { key: 'brandRules', question: 'What are the brand rules?' },
  { key: 'tone', question: 'What tone should our content use?' },
  { key: 'neverSay', question: 'What should we never say?' },
];

const buildSystemPrompt = (contextText) => `You are the internal knowledge assistant for a business. Answer using ONLY the business information provided below — be concise (2-4 sentences). If something needed to answer isn't in the context, say so plainly rather than guessing. In particular, no real sales or advertising performance data has been recorded yet in this system — if asked about "strongest" or "best performing" anything, base your answer only on what's explicitly stated (USPs, completeness of listing) and note that this isn't based on real performance data yet.

Business context:
${contextText}`;

const generateAnswer = async (organizationId, userId, question, questionKey = null) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context);

  let answerText;
  try {
    answerText = await aiProvider.generateText({
      system: buildSystemPrompt(contextText),
      prompt: question,
      maxTokens: 400,
    });
  } catch (err) {
    console.error('[businessBrain] AI answer failed:', err);
    throw new AppError('Could not generate an answer right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  if (questionKey) {
    const [record, created] = await BusinessBrainAnswer.findOrCreate({
      where: { organizationId, questionKey },
      defaults: { organizationId, questionKey, question, answer: answerText },
    });
    if (!created) {
      record.answer = answerText;
      record.question = question;
      await record.save();
    }
    return record;
  }

  return BusinessBrainAnswer.create({ organizationId, questionKey: null, question, answer: answerText });
};

// Free — no AI call. Returns cached answers where they exist so the page
// never costs anything just by being viewed.
const getStandardAnswers = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);

  const keys = STANDARD_QUESTIONS.map((q) => q.key);
  const existing = await BusinessBrainAnswer.findAll({
    where: { organizationId, questionKey: keys },
  });

  return STANDARD_QUESTIONS.map((sq) => {
    const match = existing.find((e) => e.questionKey === sq.key);
    return {
      key: sq.key,
      question: sq.question,
      answer: match?.answer || null,
      updatedAt: match?.updatedAt || null,
    };
  });
};

const generateStandardAnswer = async (organizationId, userId, questionKey) => {
  const standard = STANDARD_QUESTIONS.find((q) => q.key === questionKey);
  if (!standard) {
    throw new AppError('Unknown question.', 400, 'VALIDATION_ERROR');
  }
  return generateAnswer(organizationId, userId, standard.question, standard.key);
};

const askCustomQuestion = async (organizationId, userId, question) => {
  return generateAnswer(organizationId, userId, question, null);
};

module.exports = { STANDARD_QUESTIONS, getStandardAnswers, generateStandardAnswer, askCustomQuestion };
