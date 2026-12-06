import { act, cleanup, render } from '@testing-library/react'
import type { Editor } from '@tiptap/core'
import Document from '@tiptap/extension-document'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'
import type { ReactElement } from 'react'
import React, { lazy, StrictMode, Suspense, useEffect, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { useEditor } from './useEditor.js'

const extensions = [Document, Paragraph, Text]

// act() runs effects right after the commit, which hides the gap before them
const renderOutsideAct = async (createApp: (resolve: (editor: Editor) => void) => ReactElement) => {
  const isActEnvironment = (globalThis as any).IS_REACT_ACT_ENVIRONMENT
  const root = createRoot(document.createElement('div'))

  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = false

  try {
    return await new Promise<Editor>(resolve => {
      root.render(createApp(resolve))
    })
  } finally {
    root.unmount()
    ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = isActEnvironment
  }
}

describe('useEditor', () => {
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('keeps the editor alive until a lazy component mounts', async () => {
    const editor = await renderOutsideAct(resolve => {
      const Component = () => {
        const editor = useEditor({ extensions })

        useEffect(() => {
          resolve(editor)
        }, [editor])

        return null
      }

      const LazyComponent = lazy(() => Promise.resolve({ default: Component }))

      return React.createElement(Suspense, { fallback: null }, React.createElement(LazyComponent))
    })

    expect(editor.isDestroyed).toBe(false)
  })

  it('keeps the editor alive when timers run between the commit and its effects', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    const childEditors: Editor[] = []

    const parentEditor = await renderOutsideAct(resolve => {
      const Child = ({ editor }: { editor: Editor }) => {
        useEffect(() => {
          childEditors.push(editor)
        }, [editor])

        return null
      }

      const Component = () => {
        const editor = useEditor({ extensions })

        useEffect(() => {
          resolve(editor)
        }, [editor])

        return React.createElement(Child, { editor })
      }

      // Lets time pass after the commit, like a slow device would
      const AdvanceTimers = () => {
        useLayoutEffect(() => {
          vi.advanceTimersByTime(2000)
        }, [])

        return null
      }

      return React.createElement(
        React.Fragment,
        null,
        React.createElement(Component),
        React.createElement(AdvanceTimers),
      )
    })

    expect(childEditors[0] === parentEditor).toBe(true)
    expect(parentEditor.isDestroyed).toBe(false)
  })

  it('destroys the editor of a StrictMode render that never commits', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    const createdEditors: Editor[] = []
    const mountedEditors = new Set<Editor>()

    const Component = () => {
      const editor = useEditor({
        extensions,
        onBeforeCreate: ({ editor }) => {
          createdEditors.push(editor)
        },
      })

      useEffect(() => {
        mountedEditors.add(editor)
      }, [editor])

      return null
    }

    render(React.createElement(StrictMode, null, React.createElement(Component)))

    act(() => {
      vi.advanceTimersByTime(1000)
    })

    const [mountedEditor] = mountedEditors
    const discardedEditors = createdEditors.filter(editor => editor !== mountedEditor)

    expect(mountedEditors.size).toBe(1)
    expect(mountedEditor.isDestroyed).toBe(false)
    expect(discardedEditors.length).toBeGreaterThan(0)
    expect(discardedEditors.every(editor => editor.isDestroyed)).toBe(true)
  })

  it('destroys the editor of a render that suspends before it commits', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    const createdEditors: Editor[] = []

    const Component = () => {
      useEditor({
        extensions,
        onBeforeCreate: ({ editor }) => {
          createdEditors.push(editor)
        },
      })

      return null
    }

    const NeverLoads = lazy(() => new Promise<never>(() => {}))

    render(
      React.createElement(
        Suspense,
        { fallback: null },
        React.createElement(Component),
        React.createElement(NeverLoads),
      ),
    )

    act(() => {
      vi.advanceTimersByTime(1000)
    })

    expect(createdEditors.length).toBeGreaterThan(0)
    expect(createdEditors.every(editor => editor.isDestroyed)).toBe(true)
  })
})
