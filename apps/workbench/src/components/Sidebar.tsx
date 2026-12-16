import { useState } from "react";
import {labelMarkSvg} from "../../../../src/brand";
import type { Facets, IndexStatus, NavView } from "../types";
import {
  IconClock,
  IconCollection,
  IconFolderOpen,
  IconInbox,
  IconSource,
  IconStar,
  IconTag,
  IconTrash,
} from "./Icons";

interface SidebarProps {
  terminal?:(s:'array'|'settings')=>void;
  home?:boolean;
  onHome?:()=>void;
  onMail?:()=>void;
  onWork?:()=>void;
  dueCount:number;
  onTrials?: () => void;
  onNetwork?: () => void;

  view: NavView;
  facets: Facets | undefined;
  libraryPath: string | null;
  indexStatus: IndexStatus | undefined;
  rebuildingIndex: boolean;
  onSelect: (view: NavView) => void;
  onCreateCollection: (name: string) => void;
  onRebuildIndex: () => void;
}

function NavRow({
  active,
  icon,
  label,
  count,
  indent,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  count?: number;
  indent?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={`nav-row${active ? " is-active" : ""}${indent ? " is-indented" : ""}`} onClick={onClick}>
      <span className="nav-icon">{icon}</span>
      <span className="nav-label">{label}</span>
      {count !== undefined && count > 0 && <span className="nav-count">{count}</span>}
    </button>
  );
}

export function Sidebar({
  terminal,
  home,onHome,
  onMail,
  onWork,dueCount,
  onTrials,
  onNetwork,

  view,
  facets,
  libraryPath,
  indexStatus,
  rebuildingIndex,
  onSelect,
  onCreateCollection,
  onRebuildIndex,
}: SidebarProps) {
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState("");

  const submit = () => {
    const name = draft.trim();
    if (name) onCreateCollection(name);
    setDraft("");
    setCreating(false);
  };

  return (
    <aside className="sidebar">
      <div className="brand">
        <div style={{width:48}} aria-hidden dangerouslySetInnerHTML={{__html:labelMarkSvg}}/>
        <div>
          <p className="brand-name">RHINE LAB</p>
          <p className="brand-sub">APEX　/　工程工作台</p>
        </div>
      </div>

      <nav className="nav-scroll">
        {onHome&&<NavRow active={!!home} icon={<span>◈</span>} label="FAE 助手" onClick={onHome}/>}
        <div id="chat-rail" hidden={!home}/>
        {terminal&&<NavRow active={false} icon={<span>◇</span>} label="三维档案" onClick={()=>terminal('array')}/>}
        {onMail&&<NavRow active={false} icon={<IconInbox />} label="工作邮箱" onClick={onMail}/>}
        {onWork && <NavRow active={false} icon={<IconClock />} label="FAE 工作记录" count={dueCount} onClick={onWork}/>}
        {onTrials && <NavRow active={false} icon={<IconClock />} label="工程项目与试验" onClick={onTrials} />}
        {onNetwork && <NavRow active={false} icon={<IconCollection />} label="工程知识网络" onClick={onNetwork} />}
        <div className="nav-group">
          <p className="nav-group-title">资料库</p>
          <NavRow
            active={!home&&view.kind === "all"}
            icon={<IconCollection />}
            label="全部资源"
            count={facets?.all}
            onClick={() => onSelect({ kind: "all" })}
          />
          <NavRow
            active={!home&&view.kind === "inbox"}
            icon={<IconInbox />}
            label="智能收件箱"
            count={facets?.inbox}
            onClick={() => onSelect({ kind: "inbox" })}
          />
          <NavRow
            active={!home&&view.kind === "recent"}
            icon={<IconClock />}
            label="最近阅读"
            count={facets?.recent}
            onClick={() => onSelect({ kind: "recent" })}
          />
          <NavRow
            active={!home&&view.kind === "favorite"}
            icon={<IconStar />}
            label="收藏"
            count={facets?.favorite}
            onClick={() => onSelect({ kind: "favorite" })}
          />
        </div>

        <div className="nav-group">
          <p className="nav-group-title">
            集合
            <button type="button" className="nav-add" onClick={() => setCreating(true)} aria-label="新建集合">
              +
            </button>
          </p>
          {facets?.collections.map((item) => (
            <NavRow
              key={item.id}
              indent
              active={!home&&view.kind === "collection" && view.id === item.id}
              icon={<IconFolderOpen size={14} />}
              label={item.name}
              count={item.n}
              onClick={() => onSelect({ kind: "collection", id: item.id })}
            />
          ))}
          {creating && (
            <input
              className="nav-input"
              autoFocus
              value={draft}
              placeholder="集合名称"
              onChange={(event) => setDraft(event.target.value)}
              onBlur={submit}
              onKeyDown={(event) => {
                if (event.key === "Enter") submit();
                if (event.key === "Escape") {
                  setDraft("");
                  setCreating(false);
                }
              }}
            />
          )}
          {!creating && !facets?.collections.length && <p className="nav-empty">还没有集合</p>}
        </div>

        {!!facets?.tags.length && (
          <div className="nav-group">
            <p className="nav-group-title">标签</p>
            {facets.tags.slice(0, 12).map((item) => (
              <NavRow
                key={item.id}
                indent
                active={!home&&view.kind === "tag" && view.id === item.id}
                icon={<IconTag size={14} />}
                label={item.name}
                count={item.n}
                onClick={() => onSelect({ kind: "tag", id: item.id })}
              />
            ))}
          </div>
        )}

        {!!facets?.sources.length && (
          <div className="nav-group">
            <p className="nav-group-title">来源</p>
            {facets.sources.map((item) => (
              <NavRow
                key={item.id}
                indent
                active={!home&&view.kind === "source" && view.id === item.id}
                icon={<IconSource size={14} />}
                label={item.label}
                count={item.n}
                onClick={() => onSelect({ kind: "source", id: item.id })}
              />
            ))}
          </div>
        )}
      </nav>

      <div className="nav-footer">
        <NavRow
          active={!home&&view.kind === "trash"}
          icon={<IconTrash />}
          label="回收站"
          count={facets?.trash}
          onClick={() => onSelect({ kind: "trash" })}
        />
        {terminal&&<NavRow active={false} icon={<span>◷</span>} label="开机与声音" onClick={()=>terminal('settings')}/>}
        <div className="nav-index">
          <span className="nav-index-text" title="搜索索引状态">
            {indexStatus
              ? indexStatus.ready
                ? `已索引 ${indexStatus.indexed} 项`
                : `索引 ${indexStatus.indexed}/${indexStatus.total}`
              : "索引状态未知"}
          </span>
          <button
            type="button"
            className="nav-index-btn"
            onClick={onRebuildIndex}
            disabled={rebuildingIndex || !indexStatus}
          >
            {rebuildingIndex ? "重建中…" : "重建"}
          </button>
        </div>
        <p className="library-path" title={libraryPath ?? undefined}>
          {libraryPath ?? "资料库未连接"}
        </p>
      </div>
    </aside>
  );
}
