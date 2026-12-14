import { useCallback, useLayoutEffect, useRef } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { EditorView } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { json } from "@codemirror/lang-json";
import type { EditorProps } from "./DeferredEditor";

const editorInput = EditorView.contentAttributes.of({ tabindex: "0", "aria-multiline": "true" });
const extensions = [markdown(), EditorView.lineWrapping, editorInput];
const jsonExtensions = [json(), EditorView.lineWrapping, editorInput];
const jsonSetup = { foldGutter: false, highlightActiveLine: true };
const basicSetup = { lineNumbers: false, foldGutter: false, highlightActiveLine: false };

export default function MarkdownEditor({
  editorRef, onReady, onChange, label, format, ...props
}: EditorProps) {
  // CodeMirror reconfigures its extensions whenever onChange changes identity.
  const change = useRef(onChange);
  useLayoutEffect(() => { change.current = onChange; }, [onChange]);
  const handleChange = useCallback((text: string) => change.current(text), []);
  useLayoutEffect(() => () => { editorRef.current = null; }, [editorRef]);
  return (
    <CodeMirror
      {...props}
      style={{ height: props.height }}
      extensions={format === "json" ? jsonExtensions : extensions}
      basicSetup={format === "json" ? jsonSetup : basicSetup}
      onChange={handleChange}
      onCreateEditor={view => {
        editorRef.current = view;
        view.contentDOM.setAttribute("aria-label", label);
        onReady?.(view);
      }}
    />
  );
}
