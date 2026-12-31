import type { ComponentProps } from "react"

export function Alert({ className = "", ...props }: ComponentProps<"div">) {
  return <div data-slot="alert" role="alert" className={"alert " + className} {...props} />
}
export function AlertTitle({ className = "", ...props }: ComponentProps<"div">) {
  return <div data-slot="alert-title" className={"font-medium tracking-tight " + className} {...props} />
}
export function AlertDescription({ className = "", ...props }: ComponentProps<"div">) {
  return <div data-slot="alert-description" className={"text-sm leading-relaxed " + className} {...props} />
}
