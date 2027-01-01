// src/App.jsx — Edit exams (#review…): the exam cards supervisors keep current,
// and the sections around them. Reads ONLY from Firestore. The pieces live in
// src/review/page/; each card is src/review/ProcedureCard.jsx.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import AvailabilityOverview from './availability/AvailabilityOverview';
import EntityLinksPage from './EntityLinksPage';
import BotExportWizard from './exportWizard/BotExportWizard';
import HistoryPage from './HistoryPage';
import OutOfScopePage from './OutOfScopePage';
import { auditedDelete, auditedSet } from './audit';
import { toDocId } from './docIds';
import { otherPage } from './reviewHelpers';
import CompareView from './review/compare/CompareView';
import NewProcedureModal from './review/NewProcedureModal';
import { ProcedureCard } from './review/ProcedureCard';
import { LINKS_NOT_READY_MSG } from './review/shared';
import { toast } from './ui/feedback';
import { reviewHash } from './ui/routes';
import { cardKey, findMismatches, groupExams, sameNameKey } from './review/page/cardIndex';
import ExamList, { PAGE_SIZE } from './review/page/ExamList';
import { applyFilters, examFacts, isNarrowed, sectionTotals } from './review/page/filters';
import { FilterBar, GlanceStrip, ResultsLine } from './review/page/FilterBar';
import { EmptyList, ListSkeleton, NoSuchExam, NoSuchSection, OneExamNote } from './review/page/ListStates';
import {
  BOT_STATE_ERROR_MSG, LINKS_ERROR_MSG, OOS_ERROR_MSG, PANEL_ID, PUBLISH_ERROR_MSG, tabId,
} from './review/page/messages';
import MoreMenu from './review/page/MoreMenu';
import { buildNewCards, saveNewCards } from './review/page/newCards';
import ResultPanel from './review/page/ResultPanel';
import { PAGE_CARD } from './review/page/resultText';
import SectionTabs from './review/page/SectionTabs';
import { useFileActions } from './review/page/useFileActions';
import { focusCard } from './review/page/useKeepFocus';
import { useListFilters } from './review/page/useListFilters';
import { useReviewData } from './review/page/useReviewData';
import { useReviewRoute } from './review/page/useReviewRoute';
import { useUnsavedWork } from './review/page/useUnsavedWork';
import './ui/tokens.css';
import './review/page/page.css';

const Problem = ({ children }) => <div className="ui-banner ui-banner--problem" role="alert"><p>{children}</p></div>;

const saveProcedureContent = async (procedureName, fieldName, newHTML) => {
  await auditedSet('procedures', toDocId(procedureName), { [fieldName]: newHTML }, { label: procedureName });
};

export default function App() {
  const data = useReviewData();
  const {
    reviewsDB, dbProcedures, isLoading, isOffline, connectionError, entityLinks, entityLinksStatus,
    oosProcedures, oosStatus, publishState, publishStateError, botPublishState, botPublishStatus, cardHashes, browserOffline,
  } = data;
  // The live collections as they are now, for actions that finish after a question.
  const latest = useRef(data);
  useEffect(() => { latest.current = data; });

  const { cardStates, reportCardState, reportFacilities, hasUnsaved, askToLeave, isBusy } = useUnsavedWork();
  const files = useFileActions(latest);
  const fileInputRef = useRef(null);
  const [showNewModal, setShowNewModal] = useState(false);
  const [showBotExport, setShowBotExport] = useState(false);
  const [expandAll, setExpandAll] = useState(undefined);
  const [more, setMore] = useState({ list: '', limit: PAGE_SIZE });
  // Cards open their editor from an address only when first drawn, so one that
  // is already on the page is drawn afresh, unless it holds someone's work.
  const [remounts, setRemounts] = useState({});
  const onArrive = useCallback((next) => {
    setExpandAll(undefined);
    if (next.page !== 'ENTITY_LINKS') reportFacilities(false); // left behind with that section
    const key = sameNameKey(cardKey(next.examName, next.page));
    if (next.edit && !isBusy((k) => sameNameKey(k) === key)) {
      setRemounts((prev) => ({ ...prev, [key]: next.visit }));
    }
  }, [isBusy, reportFacilities]);
  const { route, go, editorClosed, showAllHistory } = useReviewRoute({ hasUnsaved, askToLeave, onArrive });
  const { page } = route;
  const onCardPage = page === 'SCH' || page === 'CR';

  // ---- what each card can do (stable, so an unrelated change redraws no card) ----

  // Rethrows so the card can show the failure next to the button it came from.
  // reviewsDB mirrors the collection live, so it serves as the audit `before`:
  // that keeps ticking Review done and saving a comment at one round trip.
  const updateReview = useCallback(async (key, update, label) => {
    await auditedSet('reviews', key, update, { label: label || key, before: latest.current.reviewsDB[key] ?? null });
  }, []);

  // Ties the approver's name to the card's current content. Name only: the live
  // site has no sign-in.
  const approve = useCallback(async (procedureName, approvedBy, hash) => {
    const id = toDocId(procedureName);
    await auditedSet('publishState', id, {
      procedure: procedureName,
      approvedHash: hash,
      approvedBy,
      approvedAt: new Date().toISOString(),
    }, { label: `${procedureName} (approve for publish)`, before: latest.current.publishState[id] ?? null });
  }, []);

  const removeApproval = useCallback(async (procedureName) => {
    const id = toDocId(procedureName);
    await auditedSet('publishState', id, { approvedHash: '', approvedBy: '', approvedAt: '' },
      { label: `${procedureName} (approval removed)`, before: latest.current.publishState[id] ?? null });
  }, []);

  // Tries every card, then throws one combined error so the card can say what
  // failed. If a card can't be deleted its review record is left alone: wiping
  // the comment of a card that still exists would be worse.
  // cardPage: the card's own section (the Compare page shows both).
  const deleteCards = useCallback(async (baseName, deleteBoth, cardPage = page) => {
    const targets = deleteBoth ? [`${baseName}_SCH`, `${baseName}_CR`] : [`${baseName}_${cardPage}`];
    const failures = [];
    for (const proc of targets) {
      const id = toDocId(proc);
      try {
        await auditedDelete('procedures', id, { label: proc });
      } catch (e) {
        console.warn(`procedures/${id} delete:`, e.message);
        failures.push(`${proc}: ${e.message || 'delete rejected'}`);
        continue;
      }
      try {
        await auditedDelete('reviews', id, { label: proc });
      } catch (e) {
        console.warn(`reviews/${id} delete:`, e.message);
        failures.push(`${proc} (review): ${e.message || 'delete rejected'}`);
      }
    }
    if (failures.length > 0) throw new Error(failures.join('\n'));
    // Its own address would now say "no such card".
    if (page !== 'COMPARE' && sameNameKey(route.examName) === sameNameKey(baseName)) go(reviewHash(page));
  }, [page, route.examName, go]);

  const viewHistory = useCallback((baseName) => go(reviewHash('HISTORY'), { historyFor: baseName }), [go]);

  const editExam = useCallback((baseName, cardPage) => go(reviewHash(cardPage, baseName, { edit: true })), [go]);
  // The list a Compare page was opened from ({ page, baseName, scrollY }), so
  // its back link can return to that list (its filters are kept per section)
  // at the same place. Always the list's own address: Back in the browser may
  // hold another Compare page or another section.
  const compareFrom = useRef(null);
  const returnTo = useRef(null);
  const [returnVisit, setReturnVisit] = useState(0);
  const compareExam = useCallback((baseName) => {
    if (page === 'SCH' || page === 'CR') compareFrom.current = { page, baseName, scrollY: window.scrollY };
    go(reviewHash('COMPARE', baseName));
  }, [go, page]);
  const leaveCompare = useCallback(async (toPage, comparedName) => {
    const from = compareFrom.current;
    returnTo.current = {
      page: toPage,
      names: [comparedName, from?.page === toPage ? from.baseName : ''].filter(Boolean),
      scrollY: from?.page === toPage ? from.scrollY : 0,
    };
    await go(reviewHash(toPage));
    setReturnVisit((n) => n + 1);
  }, [go]);

  // For Compare's Undo, which can run after its page has gone: the card as
  // stored now, and whether a card holds an open editor.
  // Both read this page's live copy, which stops updating once Edit exams is
  // closed: then getStored answers null and Undo refuses (isOpen false).
  const pageOpen = useRef(true);
  useEffect(() => {
    pageOpen.current = true;
    return () => { pageOpen.current = false; };
  }, []);
  const cardStatesNow = useRef(cardStates);
  useEffect(() => { cardStatesNow.current = cardStates; });
  const isOpen = useCallback(() => pageOpen.current, []);
  const getStored = useCallback((procedure) => (pageOpen.current ? latest.current.dbProcedures.find((p) => p?.Procedure === procedure) : null), []);
  const isEditing = useCallback((key) => !!cardStatesNow.current[key]?.editorOpen, []);

  const cardProps = {
    onUpdateReview: updateReview,
    onSaveProcedureContent: saveProcedureContent,
    onDeleteProcedure: deleteCards,
    onViewHistory: viewHistory,
    onCardState: reportCardState,
    onApprove: approve,
    onRemoveApproval: removeApproval,
  };

  const justCreated = useRef(null);
  const createCards = async (choice) => {
    if (entityLinksStatus !== 'ready') throw new Error(LINKS_NOT_READY_MSG);
    await saveNewCards(buildNewCards(choice, entityLinks), dbProcedures);
    justCreated.current = choice;
    toast(`Created ${choice.baseName}.`, {
      tone: 'ok',
      action: { label: 'Open it', onClick: () => editExam(choice.baseName, choice.makeSCH ? 'SCH' : 'CR') },
    });
  };

  // Once the dialog closes, go to the new card, unless that would first have to
  // ask about unsaved work in this section.
  const closeNewModal = () => {
    setShowNewModal(false);
    const made = justCreated.current;
    justCreated.current = null;
    if (!made) return;
    const target = (page === 'CR' ? made.makeCR : !made.makeSCH) ? 'CR' : 'SCH';
    if (target === page || !hasUnsaved()) go(reviewHash(target, made.baseName));
  };

  // ---- the list ----

  const { filters, searchText, typeSearch, change, clear } = useListFilters(page);
  const groups = useMemo(() => groupExams(dbProcedures), [dbProcedures]);
  const mismatchesByBase = useMemo(() => findMismatches(groups), [groups]);
  const examTypes = useMemo(
    () => [...new Set(dbProcedures.filter((p) => p?.Procedure).map((p) => p.ModalityId).filter((id) => id !== undefined && id !== null))].sort(),
    [dbProcedures],
  );
  const facts = useMemo(
    () => (onCardPage ? examFacts({ groups, page, cardHashes, publishState, reviewsDB, mismatchesByBase }) : []),
    [onCardPage, groups, page, cardHashes, publishState, reviewsDB, mismatchesByBase],
  );
  const examOrder = useMemo(() => groups.map((g) => g.baseName), [groups]);
  const disagreeNames = useMemo(() => groups.map((g) => g.baseName).filter((n) => mismatchesByBase[n]), [groups, mismatchesByBase]);
  const compareGroup = useMemo(() => {
    if (page !== 'COMPARE') return undefined;
    const wanted = sameNameKey(route.examName);
    return groups.find((g) => sameNameKey(g.baseName) === wanted);
  }, [page, route.examName, groups]);
  const cardOrder = useMemo(() => facts.map((f) => f.dbKey), [facts]);
  const totals = useMemo(() => sectionTotals(facts), [facts]);
  const { matching, listed, counts } = useMemo(() => applyFilters(facts, filters), [facts, filters]);

  // An address with an exam name shows that exam, whatever the filters say.
  const focus = useMemo(() => {
    const wanted = sameNameKey(route.examName);
    return wanted ? facts.find((f) => sameNameKey(f.group.baseName) === wanted) : undefined;
  }, [facts, route.examName]);
  const notFound = !!route.examName && !focus && !isLoading && !connectionError;
  const otherCard = notFound
    && groups.find((g) => sameNameKey(g.baseName) === sameNameKey(route.examName) && g[page === 'SCH' ? 'crItem' : 'schItem']);

  // A card with an open editor or unsaved comment stays on screen whatever the
  // filters say (ticking Review done or typing a filter would otherwise close
  // it and lose the work).
  const displayed = useMemo(() => {
    const picked = new Set(focus ? [focus] : listed);
    const rows = facts.filter((f) => picked.has(f) || cardStates[f.dbKey]);
    return focus ? [focus, ...rows.filter((f) => f !== focus)] : rows;
  }, [facts, listed, focus, cardStates]);
  const keptCount = focus ? 0 : displayed.length - listed.length;
  const listId = `${page}|${JSON.stringify(filters)}`;
  const limit = more.list === listId ? more.limit : PAGE_SIZE;

  // Undefined first, so pressing the same button again also reaches cards that
  // were opened or closed by hand since.
  const setEveryCard = (open) => {
    flushSync(() => setExpandAll(undefined));
    setExpandAll(open);
  };

  const topRef = useRef(null);
  const focusRef = useRef(null);
  const focusKey = focus?.dbKey;
  useEffect(() => {
    if (!focusKey) return;
    topRef.current?.scrollIntoView?.({ block: 'start' });
    const card = focusRef.current;
    if (card && !card.contains(document.activeElement)) focusCard(card, { preventScroll: true });
  }, [focusKey, route.visit]);

  // Back from Compare: the compared exam's card (or the one Compare was opened
  // from) in view and focused, otherwise the scroll position the list had.
  useEffect(() => {
    const back = returnTo.current;
    if (!back || back.page !== page || isLoading) return;
    returnTo.current = null;
    const node = back.names.map((n) => [...(topRef.current?.querySelectorAll('[data-card]') || [])].find((el) => el.dataset.card === cardKey(n, page))).find(Boolean);
    if (node) {
      node.scrollIntoView?.({ block: 'center' });
      focusCard(node, { preventScroll: true });
    } else {
      window.scrollTo?.(0, back.scrollY);
    }
  }, [returnVisit, page, isLoading]);

  // Closing the editor of the exam in the address takes "/edit" off it.
  const editorOpen = !!cardStates[focusKey]?.editorOpen;
  const lastEditor = useRef({});
  useEffect(() => {
    const last = lastEditor.current;
    lastEditor.current = { key: focusKey, open: editorOpen };
    if (last.key === focusKey && last.open && !editorOpen) editorClosed();
  }, [focusKey, editorOpen, editorClosed]);

  // ---- actions above the tabs ----

  // Card files wait until the list has loaded and every card's SharePoint state
  // is known; otherwise they would report "nothing to send".
  const checking = useMemo(
    () => dbProcedures.some((p) => /_(SCH|CR)$/.test(p?.Procedure || '') && !cardHashes[toDocId(p.Procedure)]),
    [dbProcedures, cardHashes],
  );
  const listNotReady = isLoading || isOffline;
  const wait = listNotReady ? 'Still loading the cards. Try again in a moment.' : checking ? 'Still checking which cards changed. Try again in a moment.' : '';
  const kind = PAGE_CARD[page];
  // The normal card export sits next to Export for bot: sending changes out is
  // the main job of this page. The rest stays under More.
  const sendChanges = onCardPage ? {
    label: `Send approved card changes to SharePoint (${wait ? '…' : totals.ready})`,
    hint: wait || (totals.ready === 0
      ? `No ${kind} card is both approved and changed yet.`
      : `Downloads a file of the approved, changed ${kind} cards to upload.`),
    disabled: !!wait || totals.ready === 0,
    onSelect: () => files.sendChanges(page),
  } : null;
  const menuItems = [
    ...(onCardPage ? [{
      id: 'comments',
      label: 'Download reviewer comments as a spreadsheet',
      hint: matching.length === 0 && !focus
        ? 'No exams match your search and filters.'
        : 'Comments and Review done for the exams that match your search and filters.',
      disabled: matching.length === 0 && !focus,
      onSelect: () => files.saveComments(page, (focus ? [focus] : matching).map((f) => f.group)),
    }] : []),
    {
      id: 'upload',
      label: files.isUploading ? 'Adding cards from a file…' : 'Add or replace cards from a file',
      hint: 'Overwrites cards that have the same name. You see which ones first.',
      disabled: files.isUploading,
      onSelect: () => fileInputRef.current?.click(),
    },
    ...(onCardPage ? [{
      id: 'every',
      emergency: true,
      label: `Send every ${kind} card to SharePoint`,
      hint: wait || (totals.total === 0
        ? `There are no ${kind} cards to send.`
        : `Overwrites all ${totals.total} in SharePoint, approved or not.`),
      disabled: !!wait || totals.total === 0,
      onSelect: () => files.sendEveryCard(page),
    }] : []),
  ];
  const noCards = !listNotReady && dbProcedures.length === 0;
  const botExportOff = oosStatus === 'error' || botPublishStatus === 'error' || noCards;

  const drawList = () => {
    if (isLoading) return <ListSkeleton offline={isOffline || browserOffline} />;
    // A failed connection is already explained by the banner above.
    if (connectionError && facts.length === 0) return null;
    return (
      <div className="ep-cards" ref={topRef}>
        {focus && <OneExamNote page={page} name={focus.group.baseName} onShowAll={() => go(reviewHash(page))} />}
        {notFound && (
          <NoSuchExam
            page={page}
            name={route.examName}
            onShowAll={() => go(reviewHash(page))}
            onOpenOther={otherCard ? () => go(reviewHash(otherPage(page), otherCard.baseName)) : undefined}
          />
        )}
        {!focus && facts.length > 0 && (
          <>
            <GlanceStrip totals={totals} checking={checking} onChoose={change} />
            <FilterBar
              filters={filters}
              searchText={searchText}
              onSearch={typeSearch}
              onChange={change}
              counts={counts}
              examTypes={examTypes}
              checking={checking}
            />
            <ResultsLine shown={displayed.length} total={totals.total} filters={filters} onClear={clear} keptCount={keptCount}>
              {displayed.length > 0 && (
                <>
                  <button type="button" className="ui-btn ui-btn--quiet" onClick={() => setEveryCard(true)}>Expand all</button>
                  <button type="button" className="ui-btn ui-btn--quiet" onClick={() => setEveryCard(false)}>Collapse all</button>
                </>
              )}
            </ResultsLine>
          </>
        )}
        <ExamList
          facts={displayed}
          order={cardOrder}
          page={page}
          limit={limit}
          onShowMore={() => setMore({ list: listId, limit: limit + PAGE_SIZE })}
          cardStates={cardStates}
          focusKey={focusKey}
          focusRef={focusRef}
          startInEdit={route.edit}
          expanded={expandAll}
          remountKey={(baseName) => remounts[sameNameKey(cardKey(baseName, page))] || 0}
          mismatchesByBase={mismatchesByBase}
          data={data}
          cardProps={cardProps}
          onCompare={compareExam}
        />
        {displayed.length === 0 && (checking && filters.sharepoint !== 'all'
          ? <ListSkeleton />
          : (
            <EmptyList
              page={page}
              pageTotal={totals.total}
              narrowed={isNarrowed(filters)}
              matchingCount={matching.length}
              status={filters.status}
              onNewCard={() => setShowNewModal(true)}
              onStatus={(status) => change({ status })}
              onClear={clear}
            />
          ))}
      </div>
    );
  };

  return (
    <>
      <div className="ep-page">
        <div className="ep-top">
          <h1>Edit exams</h1>
          <div className="ep-toolbar">
            <button
              type="button"
              className="ui-btn ui-btn--primary"
              onClick={() => setShowBotExport(true)}
              disabled={botExportOff}
              title={botExportOff ? 'There is nothing to export right now' : undefined}
            >
              Export for bot
            </button>
            {sendChanges && (
              <button
                type="button"
                className="ui-btn"
                onClick={sendChanges.onSelect}
                disabled={sendChanges.disabled}
                title={sendChanges.hint}
              >
                {sendChanges.label}
              </button>
            )}
            <button type="button" className="ui-btn" onClick={() => setShowNewModal(true)}>New exam card</button>
            <MoreMenu items={menuItems} />
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={(e) => files.upload(e.target)}
              className="ui-visually-hidden"
              tabIndex={-1}
              aria-hidden="true"
              disabled={files.isUploading}
            />
          </div>
        </div>
        <p className="ep-live-note" role="note">
          <strong>These tools change the live guidance.</strong> Every supervisor sees what you save right away. History can bring back an earlier version.
        </p>

        {browserOffline && <Problem>You&rsquo;re offline. Changes you save will wait until the connection is back, so don&rsquo;t close this page.</Problem>}
        {connectionError && <Problem>{connectionError}</Problem>}
        {entityLinksStatus === 'error' && <Problem>{LINKS_ERROR_MSG}</Problem>}
        {publishStateError && <Problem>{PUBLISH_ERROR_MSG}</Problem>}
        {oosStatus === 'error' && <Problem>{OOS_ERROR_MSG}</Problem>}
        {botPublishStatus === 'error' && <Problem>{BOT_STATE_ERROR_MSG}</Problem>}
        {files.progress && (
          <div className="ui-banner" role="status">
            <p>{files.progress.slow ? 'Still saving' : 'Saving'} {files.progress.done} of {files.progress.total} cards. Keep this page open.</p>
          </div>
        )}
        <ResultPanel result={files.result} onDismiss={files.dismissResult} />

        <SectionTabs page={page} onOpen={(p) => go(reviewHash(p))} />
        <div id={PANEL_ID} role="tabpanel" tabIndex={-1} aria-labelledby={page === 'COMPARE' ? undefined : tabId(page)} aria-label={page === 'COMPARE' ? 'Compare the two cards' : undefined}>
          {page === 'OFFERED' && (
            <AvailabilityOverview
              dbProcedures={dbProcedures}
              entityLinks={entityLinks}
              ready={!listNotReady && entityLinksStatus === 'ready'}
              onEditExam={editExam}
            />
          )}
          {page === 'ENTITY_LINKS' && (
            <EntityLinksPage entityLinks={entityLinks} linksLoaded={entityLinksStatus === 'ready'} onUnsavedChange={reportFacilities} />
          )}
          {page === 'OOS' && <OutOfScopePage oosProcedures={oosProcedures} status={oosStatus} />}
          {page === 'HISTORY' && <HistoryPage procedureBase={route.historyFor} onShowAll={showAllHistory} />}
          {route.unknown && <NoSuchSection name={route.unknown} onClear={() => go(reviewHash('SCH'))} />}
          {onCardPage && drawList()}
          {page === 'COMPARE' && (isLoading
            ? <ListSkeleton offline={isOffline || browserOffline} />
            : (
              <CompareView
                // Each exam gets its own page: nothing typed for one exam can
                // be saved onto another (leaving asks first, see useReviewRoute).
                key={sameNameKey(route.examName)}
                examName={route.examName}
                group={compareGroup}
                stillDisagree={disagreeNames}
                examOrder={examOrder}
                getStored={getStored}
                isOpen={isOpen}
                isEditing={isEditing}
                data={data}
                cardProps={cardProps}
                cardStates={cardStates}
                onBack={(toPage) => leaveCompare(toPage, compareGroup?.baseName || '')}
                onCompare={compareExam}
              />
            ))}
        </div>
      </div>
      <NewProcedureModal
        isOpen={showNewModal}
        onClose={closeNewModal}
        onCreate={createCards}
        existingProcedures={dbProcedures}
      />
      <BotExportWizard
        open={showBotExport}
        onClose={() => setShowBotExport(false)}
        dbProcedures={dbProcedures}
        oosProcedures={oosProcedures}
        botPublishState={botPublishState}
        ready={!listNotReady && !noCards && oosStatus === 'ready' && botPublishStatus === 'ready'}
      />
    </>
  );
}

// Tests and older imports reach the card through this file.
export { ProcedureCard };
