import { DragDropContext, Draggable, Droppable } from "@hello-pangea/dnd";
import { QUOTE_STATUSES } from "@/lib/crm-constants";
import QuoteCard from "@/components/crm/pipeline/QuoteCard";

export default function PipelineBoard({ quotes, contacts, nameOf, canMove, onMove, onOpen }) {
  return (
    <DragDropContext onDragEnd={(r) => r.destination && r.destination.droppableId !== r.source.droppableId && onMove(r.draggableId, r.destination.droppableId)}>
      <div className="flex gap-3 overflow-x-auto pb-4">
        {QUOTE_STATUSES.map((col) => {
          const items = quotes.filter((q) => q.status === col.key);
          return (
            <Droppable droppableId={col.key} key={col.key}>
              {(p, snap) => (
                <div ref={p.innerRef} {...p.droppableProps} className={`w-60 shrink-0 rounded-2xl p-3 ${snap.isDraggingOver ? "bg-accent/60" : "bg-secondary"}`}>
                  <div className="mb-3 flex items-center justify-between text-sm font-semibold">
                    {col.label}
                    <span className="rounded-full bg-white px-2 text-xs text-muted-foreground">{items.length}</span>
                  </div>
                  <div className="space-y-2">
                    {items.map((q, i) => (
                      <Draggable key={q.id} draggableId={q.id} index={i} isDragDisabled={!canMove}>
                        {(d) => (
                          <div ref={d.innerRef} {...d.draggableProps} {...d.dragHandleProps}>
                            <QuoteCard quote={q} contact={contacts[q.contact_id]} ownerName={nameOf(q.owner_id)} onOpen={() => onOpen(q)} />
                          </div>
                        )}
                      </Draggable>
                    ))}
                    {p.placeholder}
                  </div>
                </div>
              )}
            </Droppable>
          );
        })}
      </div>
    </DragDropContext>
  );
}