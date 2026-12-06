import type { ComponentType, SVGProps } from 'react'

type ToolIconProps = Omit<SVGProps<SVGSVGElement>, 'stroke'> & { stroke?: number | string }

/** Shell silhouettes from the approved dashboard exploration, on a 24-unit grid. */
function toolIcon(path: string) {
  return function ToolIcon({ stroke = 1.65, strokeWidth = stroke, ...props }: ToolIconProps) {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap="round" strokeLinejoin="round" aria-hidden {...props}>
        <path d={path} />
      </svg>
    )
  }
}

const icons: Record<string, ComponentType<ToolIconProps>> = {
  '/app/json-formatter': toolIcon('M9 4H8a2 2 0 0 0-2 2v3l-2 3 2 3v3a2 2 0 0 0 2 2h1 M15 4h1a2 2 0 0 1 2 2v3l2 3-2 3v3a2 2 0 0 1-2 2h-1 M11.8 12h.4'),
  '/app/api-client': toolIcon('M3 8h17l-4-4 M21 16H4l4 4 M20 8l-4 4 M4 16l4-4'),
  '/app/notes': toolIcon('M6 3h12l2 2v14l-2 2H6l-2-2V5l2-2z M8 8h8 M8 12h8 M8 16h5'),
  '/app/terminal': toolIcon('M3 5h18v14H3z M7 9l3 3-3 3 M13 15h4'),
  '/app/to-do': toolIcon('M10 6h10 M10 12h10 M10 18h10 M3 5l1.5 1.5L7 4 M3 11l1.5 1.5L7 10 M3 17l1.5 1.5L7 16'),
  '/app/data-explorer': toolIcon('M20 6c0 2-3.6 3.5-8 3.5S4 8 4 6s3.6-3.5 8-3.5S20 4 20 6z M4 6v12c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5V6 M4 12c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5'),
  '/app/password-manager': toolIcon('M6 10h12l2 2v8H4v-8l2-2z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3'),
  '/app/json-visualizer': toolIcon('M9 6h4 M6 9v6 M14 7l4 8 M9 18h6 M3 3h6v6H3z M13 3h6v6h-6z M3 15h6v6H3z M15 15h6v6h-6z'),
  '/app/snippet-manager': toolIcon('M8 4h12v13 M16 7H4v13h12z M9 10l-2 3 2 3 M11 10l2 3-2 3'),
  '/app/environment-manager': toolIcon('M4 6h16 M4 12h16 M4 18h16 M8 4v4 M15 10v4 M10 16v4'),
  '/app/api-keys': toolIcon('M13 10a5 5 0 1 0-5 5 M13 12l7 7-2 2-2-2-2 1-2-2v-2l-2-2 M8 9h.1'),
  '/app/email-validator': toolIcon('M3 5h18v14H3z M3 6l9 7 9-7'),
  '/app/secure-files': toolIcon('M3 7h7l2 2h9v11H3z M16 13v3 M15 13h2'),
  '/app/s3-drive': toolIcon('M4 7h16l-2 13H6L4 7z M6 7a6 4 0 0 1 12 0 M10 13h4'),
}

export function getFoundationToolIcon(path: string) {
  return icons[path]
}
