import assert from 'node:assert/strict'
import { test } from 'node:test'
import { install as partsInstall } from '../src/host/parts.js'
import { fakeContext } from './fake-ctx.js'

// "New session" and "Condense now" are the user's own hand on a Bot's context. An idle
// Bot's chat moves to a fresh part that opens with a handoff note the model wrote and
// the handoff package; without a usable note, with the package alone. Blank, it opens
// with nothing. A Bot that works starts no new part.

const user = (id, text, source = { kind: 'user' }) => ({ id, role: 'user', content: [{ type: 'text', text }], source })
const textOf = message => (message?.content ?? []).map(block => block.text ?? '').join('')
const refusal = pattern => error => error?.code === 'bot/busy' && pattern.test(error.message)
const NOTE_SECTIONS = ['Goals', 'Constraints and preferences', 'Progress', 'Decisions', 'Facts to keep', 'Open threads', 'Next step', 'Where to look']
const validNote = NOTE_SECTIONS.map(name => `## ${name}\n- note`).join('\n\n')
const lastText = call => (call.messages.at(-1)?.content ?? []).map(block => block.text ?? '').join('')

// Kai's chat is part `s1`, on a model route; a move makes `s2`. The model answers a note
// request with `note`: a complete note unless the test says otherwise. `events` replaces
// the part's log.
function makeHarness({ messages = [user('u1', 'Port the parser')], services = {}, note, events } = {}) {
  const warnings = []
  const followed = []
  const created = []
  const noteCalls = []
  const ctx = fakeContext({ services })
  ctx.logger = { warn: (...args) => warnings.push(args.join(' ')), info() {} }
  ctx.sessions = { flush: async () => {} }
  ctx.workspaceRegistry = { archiveSession: async () => {} }
  ctx.llm = { resolveModelInfo: async () => ({ context: { contextWindow: 200_000 }, defaultMaxTokens: 8_192 }) }
  const bot = { id: 'b1', name: 'Kai', sessionId: 's1', model: 'deepseek-official/deepseek-chat', segments: [] }
  const idle = (id, session) => ({
    id,
    session,
    status: 'idle',
    whenIdle: async () => {},
    runMaintenance: async job => job(AbortSignal.timeout(10_000)),
    inbox: { nextStep: [], nextTurn: [] },
    followup: message => followed.push(message),
    send: async () => {},
  })
  const session = id => ({ id, header: { cwd: '/tmp/team' }, requestHeader: () => ({ config: { provider: 'deepseek-official', model: 'deepseek-chat' }, tools: [] }), deriveMessages: () => messages, toolHistory: () => [] })
  const agent = idle('s1', session('s1'))
  const fresh = idle('s2', { ...session('s2'), requestHeader: () => ({ config: {} }), deriveMessages: () => [] })
  const live = new Map()
  const rt = {
    ctx,
    config: {},
    state: { bots: { b1: bot }, rooms: {}, prefs: {}, exchanges: [], capabilities: { items: {} }, switching: {}, questions: {}, views: {} },
    warn: (...args) => warnings.push(args.join(' ')),
    async save() {
      if (bot.sessionId) rt.chatOwners.set(bot.sessionId, bot.id)
    },
    async load() {},
    readOnly: () => undefined,
    botOf: id => rt.state.bots[id],
    roomOf: () => undefined,
    selfOf: () => 'b1',
    chatOf: () => bot.sessionId,
    sessionOfRoom: () => undefined,
    isBotSession: id => ['s1', 's2', 'g1'].includes(id),
    isLocalAgentRef: ref => typeof ref === 'string' && ref.startsWith('local-'),
    isLocalAgentRoute: route => typeof route === 'string' && route.startsWith('local-'),
    engineOf: ref => (ref?.startsWith('local-') ? ref.split('/')[0] : 'model'),
    engineOfBot: subject => rt.engineOf(subject?.model),
    chatOwners: new Map([['s1', 'b1']]),
    groupOwners: new Map(),
    pastOwners: new Map(),
    roomOwners: new Map(),
    teamTools: [],
    live,
    liveOf: (id) => {
      if (!live.has(id)) live.set(id, {})
      return live.get(id)
    },
    groupSessionsOf: () => [],
    // The part's log, newest first: one exchange that had its answer.
    eventsBackwards: events ?? async function* (_sessionId, _signal, _pages, scan) {
      yield { type: 'assistant/message', seq: 2, time: 2, data: { message: { role: 'assistant', content: [{ type: 'text', text: 'Parser ported.' }] } } }
      yield { type: 'user/message', seq: 1, time: 1, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'Port the parser' }] } }
      if (scan) scan.complete = true
    },
    historyEntry: () => undefined,
    resolveAgent: async id => (id === 's2' ? fresh : agent),
    createSession: async (...args) => { created.push(args); return 's2' },
    desiredModel: async subject => subject.model,
    desiredEffort: async () => undefined,
    selectSessionModel: async () => {},
    applyModel: async () => {},
    applyPermission: async () => {},
    ensureCapabilities: async () => {},
    renewMemory: () => {},
    moveSchedules: async () => {},
    closeLocalAgentSession: async () => {},
    teamFolder: () => '/tmp/team',
    workDirOf: () => '/tmp/team',
    isFolder: async () => true,
    tagUsage: list => list,
    defaultModel: async () => undefined,
    runningJobs: () => [],
    assembleLlm: async (call) => {
      noteCalls.push(call)
      return note === undefined
        ? { finish: { kind: 'stop' }, blocks: () => [{ type: 'text', text: validNote }], usage: {} }
        : note(call)
    },
  }
  partsInstall(rt)
  const until = async (check) => {
    for (let i = 0; i < 200 && !check(); i += 1) await new Promise(resolve => setTimeout(resolve, 10))
    assert.ok(check(), 'the move did not finish')
  }
  return { ctx, rt, bot, agent, fresh, followed, created, warnings, noteCalls, until }
}

test('a new session moves an idle Bot to a fresh part with a handoff note the model wrote', async () => {
  const run = makeHarness()
  assert.equal(await run.rt.newPart('s1'), true)
  await run.until(() => run.bot.sessionId === 's2' && !run.rt.isSwitchingPart('s1'))
  assert.deepEqual(run.bot.segments.map(segment => segment.sessionId), ['s1'])
  // The model is asked for the note on the conversation's own route, told why the part moves on.
  assert.equal(run.noteCalls.length, 1)
  assert.equal(run.noteCalls[0].model, 'deepseek-chat')
  assert.match(lastText(run.noteCalls[0]), /The user started a new conversation, so it moves on to a fresh conversation now/)
  assert.equal(run.bot.segments[0].fallback, undefined)
  assert.match(run.bot.segments[0].note, /^## Goals\n- note/)
  assert.equal(run.followed.length, 1)
  const text = textOf(run.followed[0])
  assert.match(text, /\[Handoff · part 2\]/)
  assert.match(text, /because the user started a new conversation/)
  assert.match(text, /## Handoff note\n## Goals\n- note/)
  assert.match(text, /Port the parser/)
  assert.equal(run.rt.chatOwners.get('s2'), 'b1')
})

test('without a usable note, the new session still starts, with the handoff package alone', async () => {
  const run = makeHarness({ note: () => { throw new Error('the model route is down') } })
  assert.equal(await run.rt.newPart('s1'), true)
  await run.until(() => run.bot.sessionId === 's2' && !run.rt.isSwitchingPart('s1'))
  assert.equal(run.bot.segments[0].fallback, 'manual')
  assert.match(textOf(run.followed[0]), /DS Bot put this note together without the model, because a fresh conversation was started/)
  assert.match(textOf(run.followed[0]), /Port the parser/)
  // `rt.warn` gets the format string and the values; the logger fills them in.
  assert.ok(run.warnings.some(line => /new session of %s was not written; it starts with the messages only: %s Kai Error: the model route is down/.test(line)), run.warnings.join('\n'))
})

test('a blank new session moves the same way and carries nothing', async () => {
  const run = makeHarness()
  assert.equal(await run.rt.newPart('s1', { blank: true }), true)
  await run.until(() => run.bot.sessionId === 's2' && !run.rt.isSwitchingPart('s1'))
  assert.deepEqual(run.bot.segments.map(segment => segment.sessionId), ['s1'])
  assert.deepEqual(run.followed, [])
  // Nothing opens the fresh part, so no note is asked for.
  assert.deepEqual(run.noteCalls, [])
  // Nothing is marked for delivery again after a restart: there is nothing to deliver.
  assert.equal(run.rt.state.switching.s1, undefined)
})

test('a part in which nothing arrived yet is already new, and does not move', async () => {
  // What DS Bot opens a part with, a checkpoint, and the Bot's answer to the handoff: no news.
  const run = makeHarness({ events: async function* () {
    yield { type: 'assistant/message', seq: 4, time: 4, data: { message: { role: 'assistant', content: [{ type: 'text', text: 'Noted. I have my handoff note and carry on from here.' }] } } }
    yield { type: 'user/message', seq: 3, time: 3, data: { source: { kind: 'compact-checkpoint', compactionId: 'c1' }, content: [{ type: 'text', text: 'This is an automatically generated checkpoint condensing an earlier span of the conversation.' }] } }
    yield { type: 'user/message', seq: 2, time: 2, data: { source: { kind: 'bot', form: 'relay', role: 'handoff', senderName: 'DS Bot', handoff: true }, content: [{ type: 'text', text: '[Handoff · part 2]' }] } }
    yield { type: 'user/message', seq: 1, time: 1, data: { source: { kind: 'ds-bot-own-memory', form: 'snapshot' }, content: [{ type: 'text', text: '## Your memory' }] } }
  } })
  const fresh = error => error?.code === 'bot/fresh' && /already new/.test(error.message)
  await assert.rejects(run.rt.newPart('s1'), fresh)
  await assert.rejects(run.rt.newPart('s1', { blank: true }), fresh)
  assert.equal(run.bot.sessionId, 's1')
  assert.deepEqual(run.noteCalls, [])
  assert.deepEqual(run.created, [])
})

test('a new session is refused while the Bot works, and the part stays', async () => {
  for (const [what, busy] of [
    ['a turn runs', run => { run.agent.status = 'running' }],
    ['a subagent works', run => { run.rt.hasSubagents = () => true }],
    ['an approval waits', run => { run.rt.waitsForApproval = () => true }],
    ['a background job runs', run => { run.rt.runningJobs = () => [{ id: 'j1', status: 'running' }] }],
    ['a job of an earlier part still runs', run => {
      run.rt.jobPartsOf = () => ['s0']
      run.rt.runningJobs = id => (id === 's0' ? [{ id: 'j1', status: 'running' }] : [])
    }],
    ['the job list cannot be read', run => { run.rt.runningJobs = () => undefined }],
  ]) {
    const run = makeHarness()
    busy(run)
    await assert.rejects(run.rt.newPart('s1'), refusal(/working/), what)
    await assert.rejects(run.rt.newPart('s1', { blank: true }), refusal(/working/), what)
    assert.equal(run.bot.sessionId, 's1', what)
    assert.deepEqual(run.created, [], what)
  }
  // A second request while the first move is under way changes nothing.
  const run = makeHarness()
  let release
  run.agent.runMaintenance = job => new Promise(resolve => { release = () => resolve(job(AbortSignal.timeout(10_000))) })
  const first = run.rt.newPart('s1')
  await new Promise(resolve => setImmediate(resolve))
  await assert.rejects(run.rt.newPart('s1'), refusal(/already moving/))
  release()
  assert.equal(await first, true)
  await run.until(() => run.bot.sessionId === 's2')
})

test('a group member moves with a handoff, or blank: nothing is carried and no note is asked for', async () => {
  const inGroup = () => {
    const run = makeHarness()
    const room = { id: 'r1', name: 'Room', members: ['b1'], sessions: { b1: 'g1' }, segments: {} }
    run.rt.groupOwners.set('g1', { botId: 'b1', roomId: 'r1' })
    run.rt.roomOf = () => room
    run.rt.sessionOfRoom = () => 'room-own'
    run.rt.selectRoomSession = async () => {}
    run.rt.settleRoomReports = async () => {}
    const member = { ...run.agent, id: 'g1', session: { ...run.agent.session, id: 'g1' } }
    run.rt.resolveAgent = async id => (id === 's2' ? run.fresh : member)
    return { ...run, room }
  }
  const moved = inGroup()
  assert.equal(await moved.rt.newPart('g1'), true)
  await moved.until(() => moved.room.sessions.b1 === 's2' && !moved.rt.isSwitchingPart('g1'))
  assert.deepEqual(moved.room.segments.b1.map(segment => segment.sessionId), ['g1'])
  assert.match(textOf(moved.followed[0]), /your conversation in the group chat "Room"/)
  assert.equal(moved.bot.sessionId, 's1', "the Bot's own chat stays")

  const blank = inGroup()
  assert.equal(await blank.rt.newPart('g1', { blank: true }), true)
  await blank.until(() => blank.room.sessions.b1 === 's2' && !blank.rt.isSwitchingPart('g1'))
  assert.deepEqual(blank.room.segments.b1.map(segment => segment.sessionId), ['g1'])
  assert.deepEqual(blank.followed, [])
  assert.deepEqual(blank.noteCalls, [])
  assert.equal(blank.rt.state.switching.g1, undefined)
  assert.equal(blank.bot.sessionId, 's1')
})

test('whether a conversation is already new tells the button when to rest', async () => {
  // Nothing but what DS Bot opens a part with and the Bot's answer to it: already new.
  const opened = makeHarness({ events: async function* () {
    yield { type: 'assistant/message', seq: 2, time: 2, data: { message: { role: 'assistant', content: [{ type: 'text', text: 'Noted. I have my handoff note and carry on from here.' }] } } }
    yield { type: 'user/message', seq: 1, time: 1, data: { source: { kind: 'bot', form: 'relay', role: 'handoff', senderName: 'DS Bot', handoff: true }, content: [{ type: 'text', text: '[Handoff · part 2]' }] } }
  } })
  assert.equal(await opened.rt.partIsFresh({ botId: 'b1' }), true)
  assert.equal(await opened.rt.partIsFresh({ botId: 'b1', sessionId: 's1' }), true)
  // A user message arrived: not new any more.
  const used = makeHarness()
  assert.equal(await used.rt.partIsFresh({ botId: 'b1' }), false)
  // The jobs of a conversation are its part's own and those of the parts kept for theirs.
  used.rt.jobPartsOf = () => ['s0']
  used.rt.runningJobs = id => (id === 's0' ? [{ id: 'j1' }] : [{ id: 'j2' }])
  assert.deepEqual(used.rt.jobsOf('s1').map(job => job.id), ['j2', 'j1'])
})

test('condense now asks for the checkpoint in place, and is refused while the Bot works', async () => {
  const condensed = []
  const compaction = {
    async compactNow(agent) { condensed.push(agent.id); return { ok: true } },
    async compactIfNeeded() { return null },
    async summarize() { return { summary: [{ type: 'text', text: 'ok' }] } },
  }
  // DS Bot wraps a Session's compaction engine when its Agent arrives.
  const adopted = services => {
    const run = makeHarness({ services })
    for (const listener of run.ctx.listeners.get('agent/created') ?? []) listener({ agent: run.agent })
    return run
  }
  const run = adopted({ compaction })
  assert.equal(await run.rt.compactNow('s1'), true)
  assert.deepEqual(condensed, ['s1'])
  assert.equal(run.bot.sessionId, 's1')
  run.agent.status = 'running'
  await assert.rejects(run.rt.compactNow('s1'), refusal(/working/))
  // A Bot that offers no condensing cannot be condensed by hand either.
  await assert.rejects(adopted({}).rt.compactNow('s1'), /cannot be condensed here/)
})
