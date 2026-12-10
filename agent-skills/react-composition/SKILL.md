---
name: react-composition
description: Shapes React components so they grow by composition instead of props: compound components over a shared context, state lifted into providers behind a state, actions and meta interface, explicit variants instead of boolean modes, children over render props, and the React 19 API changes. For the frontend builder in a React project. Use when a component is gaining boolean props or variants, when siblings need state trapped inside a component, or when you design a reusable component API.
---

# React Composition

> Cubicle's edition of `composition-patterns` from vercel-labs/agent-skills (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief. `code-simplification` covers refactoring safely; this skill says what shape to refactor toward.

## When to use

- Only when `react` is a dependency in `package.json`.
- A component is getting a boolean prop that changes what it renders, or already has several.
- A sibling outside a component needs its state or actions (a preview, a submit button in a dialog footer).
- You're designing a component other parts of the app will reuse.
- Not for a small component whose one or two props only change its styling. Composition there is more code for nothing.

## Before you start

1. `get_my_task`. Note the React version: section 7 needs 19.
2. Read the component and every call site. List each boolean prop, what it changes in the output, and which combinations callers really use.
3. Follow the project's existing compound components if it has any: their naming (`Card.Header` or `CardHeader`), file layout and context style.

## 1. No boolean-prop sprawl (critical)

Each boolean that changes what renders doubles the states: three make 8 combinations, most never tested. Never add `isThread`, `isEditing` or `isDMThread` to customize behaviour. The sign is nested ternaries on props inside the JSX:

```tsx
// before: one component, hidden modes
<Composer isThread channelId="abc" isEditing={false} showAttachments />
```

Compose the pieces each case needs instead (sections 2 and 4). Each variant says what it renders; they share parts, not one monolithic parent.

## 2. Compound components (high)

Split a complex component into parts that read shared context, not props. Callers compose the parts they need.

```tsx
const ComposerContext = createContext<ComposerContextValue | null>(null)

function useComposer(): ComposerContextValue {
  const value = use(ComposerContext)
  if (value === null) throw new Error("Composer parts must be inside a Composer provider.")
  return value
}

function ComposerInput() {
  const { state, actions } = useComposer()
  return <textarea value={state.input} onChange={(e) => actions.update((s) => ({ ...s, input: e.target.value }))} />
}

function ComposerSubmit() {
  const { actions } = useComposer()
  return <button type="button" onClick={actions.submit}>Send</button>
}

export const Composer = { Provider: ComposerProvider, Frame: ComposerFrame, Input: ComposerInput, Footer: ComposerFooter, Submit: ComposerSubmit }
```

The `useComposer` guard is Cubicle's addition: under strict TypeScript the context can be `null`, and a plain-sentence error beats a crash on `undefined`.

## 3. Lift state into a provider (high)

When something outside the component needs its state, move the state up into a provider. Don't:

- sync child state up with a `useEffect` that calls `onInputChange` on every change, or
- read child state through a ref at submit time.

```tsx
function ForwardMessageDialog() {
  return (
    <ForwardMessageProvider>
      <Dialog>
        <Composer.Frame>
          <Composer.Input />
        </Composer.Frame>
        <MessagePreview />   {/* reads state, outside the frame */}
        <ForwardButton />    {/* calls actions.submit, outside the frame */}
      </Dialog>
    </ForwardMessageProvider>
  )
}
```

What matters is the provider boundary, not visual nesting. A component only needs to be inside the provider.

## 4. One context interface: state, actions, meta (high)

Define a generic interface that any provider can implement. UI parts consume the interface; only the provider knows whether state comes from `useState`, a global store or a server sync.

```tsx
type ComposerState = { input: string; attachments: Attachment[]; isSubmitting: boolean }

interface ComposerContextValue {
  state: ComposerState
  actions: { update: (fn: (s: ComposerState) => ComposerState) => void; submit: () => void }
  meta: { inputRef: React.RefObject<HTMLTextAreaElement | null> }
}

function ChannelProvider({ channelId, children }: { channelId: string; children: React.ReactNode }) {
  const { state, update, submit } = useGlobalChannel(channelId)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  return <ComposerContext value={{ state, actions: { update, submit }, meta: { inputRef } }}>{children}</ComposerContext>
}
```

A `ForwardMessageProvider` with local `useState` implements the same interface, and the same `Composer.Input` works under both. Swap the provider, keep the UI. A UI part that imports a specific store hook (`useChannelComposerState`) is coupled; move that call into a provider.

## 5. Explicit variants (medium)

One named component per mode, each composing the parts it needs:

```tsx
function ThreadComposer({ channelId }: { channelId: string }) {
  return (
    <ThreadProvider channelId={channelId}>
      <Composer.Frame>
        <Composer.Input />
        <AlsoSendToChannelField channelId={channelId} />
        <Composer.Footer>
          <Composer.Submit />
        </Composer.Footer>
      </Composer.Frame>
    </ThreadProvider>
  )
}
```

`<ThreadComposer channelId="abc" />` says what it renders; `<Composer isThread />` doesn't. Each variant states its provider, its parts and its actions. No impossible combinations.

## 6. Children over render props (medium)

Use `children` to compose structure, not `renderHeader`, `renderFooter` or `renderActions` props. Children read naturally and need no callback signature.

```tsx
<Composer.Frame>
  <CustomHeader />
  <Composer.Input />
  <Composer.Footer>
    <SubmitButton />
  </Composer.Footer>
</Composer.Frame>
```

A render prop stays when the parent passes data back: `renderItem={({ item, index }) => <Row item={item} index={index} />}`.

## 7. React 19 (only on 19 and later)

- `ref` is a regular prop: drop `forwardRef`. `function Input({ ref, ...props }: Props & { ref?: React.Ref<HTMLInputElement> })`.
- `use(MyContext)` replaces `useContext(MyContext)`, and unlike it may be called inside a condition.
- `<MyContext value={...}>` renders the provider; `MyContext.Provider` is no longer needed.

On React 18, keep `forwardRef`, `useContext` and `.Provider`; the rest of this skill still applies.

## If you're building

Refactor in small steps with the tests green after each (`code-simplification` and `test-driven-development` cover the loop):

1. Write down the variants callers use today, from the call-site list.
2. Extract the shared parts as compound components that read context.
3. Add a provider per state source, implementing the one interface.
4. Write one explicit variant per mode and move call sites to it.
5. Delete the boolean props once no caller passes them.

Without React Compiler, a provider's `value` object is new on every render, so every consumer re-renders. Wrap it in `useMemo` when the provider re-renders often.

In the PR body, name the variants you created and which boolean props each one replaced.

## Red flags

- A new boolean prop that changes what a component renders.
- Nested ternaries on props inside JSX.
- A `useEffect` that copies child state up to a parent, or a parent reading child state through a ref.
- A UI part importing a specific store hook instead of the context.
- `renderX` props for static structure.
- `forwardRef` or `useContext` added in a React 19 project.

## Done when

- No component in the change gained a boolean that changes what it renders.
- Shared state lives in a provider behind the state, actions and meta interface.
- Each mode is a named variant, and the `open_pull_request` body lists them with the props they replaced.
- The project's test command passes.
