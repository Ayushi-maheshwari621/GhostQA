import type { ComponentProps } from "react"

export function Alert({ className = "", ...props }: ComponentProps<"div">) {
  return <div data-slot="alert" role="alert" className={"relative w-full rounded-lg border border-rose-400/30 bg-rose-400/5 px-4 py-3 my-4 text-sm " + className} {...props} />
}
export function AlertTitle({ className = "", ...props }: ComponentProps<"div">) {
  return <div data-slot="alert-title" className={"font-medium tracking-tight " + className} {...props} />
}
export function AlertDescription({ className = "", ...props }: ComponentProps<"div">) {
  return <div data-slot="alert-description" className={"text-sm leading-relaxed " + className} {...props} />
}
