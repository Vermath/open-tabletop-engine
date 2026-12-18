import type { TableClock, TableTools, TableToolsCommand } from "@open-tabletop/api-contracts";
import type { ReactNode } from "react";
import type { CampaignMemberInfo } from "./api.js";

export interface TableToolControls {
  tools: TableTools;
  seat?: CampaignMemberInfo;
  canManage: boolean;
  busy: boolean;
  send(command: TableToolsCommand): Promise<boolean>;
}

export interface TablePlayer {
  id: string;
  name: string;
}

export interface TableQuestionControls extends TableToolControls {
  players: TablePlayer[];
  playerId?: string;
}

export function ToolRing({ value, max, segmented, color, children }: {
  value: number;
  max: number;
  segmented?: boolean;
  color: TableClock["color"];
  children: ReactNode;
}) {
  const step = 100 / Math.max(max, 1);
  const circle = { cx: 50, cy: 50, r: 44, pathLength: 100 };
  return <div className="table-tool-ring" data-color={color}>
    <svg aria-hidden="true" viewBox="0 0 100 100" fill="none" strokeWidth={segmented ? 10 : 6}>
      <g transform="rotate(-90 50 50)">
        {segmented ? Array.from({ length: max }, (_, index) =>
          <circle key={index} {...circle} className={index < value ? "filled" : undefined}
            strokeDasharray={(step - 1.6) + " 100"} strokeDashoffset={-index * step - 0.8} />)
          : <>
            <circle {...circle} />
            {value > 0 && <circle {...circle} className="filled" strokeLinecap="round" strokeDasharray={Math.min(100, value * step) + " 100"} />}
          </>}
      </g>
    </svg>
    <div>{children}</div>
  </div>;
}
