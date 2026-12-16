import { useGT } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import { Button } from "../ui/button";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../ui/menu";
import { activityFilters, type ActivityDay, type ActivityFilter } from "./sidebarActivity";

export function SidebarActivityControls({
  filter,
  counts,
  onFilter,
}: {
  filter: ActivityFilter;
  counts: Readonly<Record<ActivityFilter, number>>;
  onFilter: (filter: ActivityFilter) => void;
}) {
  const gt = useGT();
  const labels = {
    all: gt({ context: "activity filter: all threads" })`All`,
    input: gt({ context: "activity filter: input or approval required" })`Needs input`,
    working: gt({ context: "activity filter: threads currently running" })`Working`,
    completed: gt({ context: "activity filter: completed threads" })`Completed`,
    failed: gt({ context: "activity filter: failed threads" })`Failed`,
  };
  return (
    <div className="flex min-h-8 flex-wrap items-center gap-x-1 ps-2">
      <span className="text-xs font-medium text-sidebar-muted-foreground">{gt`Activity`}</span>
      <Menu>
        <MenuTrigger
          render={<Button size="compact" variant="ghost-muted" className="ms-auto max-w-full" />}
        >
          <span className="truncate">{labels[filter]}</span>
          <span className="tabular-nums">{counts[filter]}</span>
          <ChevronDownIcon aria-hidden />
        </MenuTrigger>
        <MenuPopup align="end">
          <MenuRadioGroup value={filter} onValueChange={onFilter}>
            {activityFilters.map((value) => (
              <MenuRadioItem key={value} value={value} closeOnClick>
                <span className="flex items-center justify-between gap-6">
                  <span>{labels[value]}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {counts[value]}
                  </span>
                </span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuPopup>
      </Menu>
    </div>
  );
}

export function SidebarActivityDay({ day }: { day: ActivityDay }) {
  const gt = useGT();
  return (
    <li className="list-none px-2 pt-2 pb-1 text-xs font-medium text-sidebar-muted-foreground">
      <h3>
        {day === "today"
          ? gt`Today`
          : day === "yesterday"
            ? gt`Yesterday`
            : gt({ context: "threads older than yesterday" })`Earlier`}
      </h3>
    </li>
  );
}
