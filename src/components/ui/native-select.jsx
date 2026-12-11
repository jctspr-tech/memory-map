// Adapted manually from shadcn/ui new-york-v4. See SHADCN-SOURCE.md and LICENSE.
import { cn } from 'cn';
import { ChevronDownIcon } from 'lucide-react';

function NativeSelect({ className, size = 'default', ...props }) {
  return <div className="group/native-select relative w-full has-[select:disabled]:opacity-50" data-slot="native-select-wrapper">
    <select data-slot="native-select" data-size={size} className={cn(
      'block h-auto min-h-[43px] w-full min-w-0 appearance-none rounded-md border border-solid border-input bg-background px-[10px] py-[9px] pr-9 text-base text-foreground transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed aria-invalid:border-destructive',
      className,
    )} {...props} />
    <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground select-none" aria-hidden="true" data-slot="native-select-icon" />
  </div>;
}

function NativeSelectOption({ className, ...props }) {
  return <option data-slot="native-select-option" className={cn('bg-[Canvas] text-[CanvasText]', className)} {...props} />;
}

function NativeSelectOptGroup({ className, ...props }) {
  return <optgroup data-slot="native-select-optgroup" className={cn('bg-[Canvas] text-[CanvasText]', className)} {...props} />;
}

export { NativeSelect, NativeSelectOption, NativeSelectOptGroup };
