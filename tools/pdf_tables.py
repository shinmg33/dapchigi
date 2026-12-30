"""Recover ruled tables without treating a paragraph border as a table.

Only coordinate-backed, uniquely matched text can be replaced by a layout.
The original text, word order, grading inputs and highlight offsets stay intact.
"""
import re


def contains(outer, inner, gap=0):
    return (outer[0]-gap <= inner[0] and outer[1]-gap <= inner[1] and
            inner[2] <= outer[2]+gap and inner[3] <= outer[3]+gap)


def intersects(a, b, gap=0):
    return all(max(a[i], b[i]) <= min(a[i+2], b[i+2])+gap for i in (0, 1))


def vector_lines(page):
    """Yield neutral thin borders. Other marks require visual review."""
    if hasattr(page, 'get_drawings'):
        for path in page.get_drawings():
            color = path.get('color') or ()
            fill = path.get('fill') or ()
            # Word processors often draw rules as thin filled strips.
            if path['type'] == 'f' and fill and max(fill)-min(fill)<=.02 and max(fill)<.9:
                items = path['items']
                # Some word processors emit a closed four-segment fill instead of re.
                if len(items)==4 and all(e[0]=='l' for e in items):
                    x,y,r,b = path['rect']
                    if (all(a[2]==c[1] and (a[1].x==a[2].x or a[1].y==a[2].y)
                            for a,c in zip(items,items[1:]+items[:1])) and
                            {tuple(e[1]) for e in items}=={(x,y),(x,b),(r,y),(r,b)}):
                        items = [('re',path['rect'])]
                for item in items:
                    if item[0] == 're':
                        x,y,r,b = item[1]
                        if 0<b-y<=1.5 and r-x>=4:
                            yield (x,(y+b)/2,r,(y+b)/2)
                            continue
                        if 0<r-x<=1.5 and b-y>=4:
                            yield ((x+r)/2,y,(x+r)/2,b)
                            continue
                    yield None
                continue
            if (path['type'] != 's' or not color or max(color)-min(color) > .02 or
                    (path.get('width') or 0)>2 or path.get('dashes') not in ('[] 0', None)):
                yield None
                continue
            for item in path['items']:
                if item[0] == 'l':
                    yield (*item[1], *item[2])
                elif item[0] == 're':
                    x, y, r, b = item[1]
                    yield from ((x,y,r,y), (x,b,r,b), (x,y,x,b), (r,y,r,b))
                else:
                    yield None
    else:  # pdfplumber uses PDF points, top down for top and bottom.
        for edge in page.edges:
            color = edge.get('stroking_color')
            if (edge.get('fill') or not edge.get('stroke') or (edge.get('linewidth') or 0)>2 or
                    isinstance(color, (list,tuple)) and color and max(color)-min(color) > .02):
                yield None
            else:
                yield (edge['x0'], edge['top'], edge['x1'], edge['bottom'])


def axes(lines, axis):
    """Cluster coincident rules and check whether each spans the full grid."""
    other = 1-axis
    spans = {}
    for edge in sorted(lines, key=lambda e:e[axis]):
        if edge[axis] == edge[axis+2]:
            key = next((x for x in spans if abs(x-edge[axis]) <= .75), edge[axis])
            spans.setdefault(key, []).append((edge[other],edge[other+2]))
    low, high = min(e[other] for e in lines), max(e[other+2] for e in lines)
    def complete(intervals):
        cursor = low
        for a,b in sorted(intervals):
            if a > cursor+.75:
                return False
            cursor = max(cursor,b)
        return cursor >= high-.75
    return {x:complete(parts) for x,parts in spans.items()}


def inspect(page, words, extra_art, lines_from):
    """Return local geometry only. Bound work on plots or pathological PDFs."""
    lines = []
    for i,edge in enumerate(vector_lines(page)):
        if i >= 512:
            return True
        if edge is None:
            extra_art = True
            continue
        x,y,r,b = edge
        if (x == r) == (y == b):
            extra_art = True
            continue
        lines.append((min(x,r),min(y,b),max(x,r),max(y,b)))
    if not lines or not words or len(words)>12000:
        return bool(lines or extra_art)

    tables = []
    while lines:
        # Touching segments form one grid. A nested grid can be disconnected
        # from its parent, so prefer the outermost table in a second pass.
        group = [lines.pop()]
        for edge in group:
            rest = []
            for other in lines:
                (group if intersects(edge,other,.75) else rest).append(other)
            lines = rest
        xs, ys = axes(group,0), axes(group,1)
        if any(len(a)<2 or not a[min(a)] or not a[max(a)] for a in (xs,ys)):
            extra_art = True
            continue
        rect = [min(xs),min(ys),max(xs),max(ys)]
        selected = [w for w in words if intersects(rect,w)]
        if len(selected)<2 or not all(contains(rect,w,.5) for w in selected):
            extra_art = True
            continue
        rows = lines_from(selected,rect[2]-rect[0])
        if len(rows)<2:
            extra_art = True
            continue
        if len(xs) == len(ys) == 2:
            # A frame around just one or several choices may be an answer mark.
            if (any(re.match(r'^\s*(?:[①-⑩]|\(\d+\)|[가-힣ㄱ-ㅎA-Ja-j0-9][.)])',r[2]) for r in rows)
                    and not re.match(r'^\s*(?:정\s*답|답안?|해\s*설|풀이|answer|explanation)\s*[:：]',rows[0][2],re.I)):
                extra_art = True
            continue
        if min(len(xs),len(ys))<3:
            extra_art = True
            continue
        table = dict(rect=rect, lines=[line[2] for line in rows])
        if all(xs.values()) and all(ys.values()) and len(xs)<=9 and len(ys)<=101:
            grid = [['' for _ in range(len(xs)-1)] for _ in range(len(ys)-1)]
            def slot(positions,w,j):
                return next((k for k,(a,b) in enumerate(zip(positions,list(positions)[1:]))
                             if a-.5<=w[j] and w[j+2]<=b+.5),None)
            for w in sorted(selected,key=lambda w:(w[1],w[0])):
                col, row = slot(xs,w,0), slot(ys,w,1)
                if col is None or row is None:
                    break
                grid[row][col] += w[4]
            else:
                table['grid'] = grid
        tables.append(table)

    keep = []
    for table in tables:
        if any(t is not table and contains(t['rect'],table['rect']) for t in tables):
            continue
        if any(t is not table and intersects(table['rect'],t['rect']) for t in tables):
            table.pop('grid',None)
        elif extra_art and 'grid' in table:
            table['candidateGrid'] = table.pop('grid')
        keep.append(table)
    return dict(manual=bool(extra_art),tables=keep) if keep else bool(extra_art)


def manual(layout):
    return layout['manual'] if isinstance(layout,dict) else bool(layout)


def grids(layout):
    return layout['tables'] if isinstance(layout,dict) else []


def unknown_gap(rows, layout):
    return any(wide and not any(t['rect'][1]-.5<=top and end<=t['rect'][3]+.5 and line in t['lines']
                               for t in grids(layout)) for top,end,line,wide in rows)


def collect(entry, role, page, layout, *, automatic=False):
    if role not in ('question','answer'):
        return
    for table in grids(layout):
        if contains(page['rect'],table['rect']):
            region = dict(page,rect=table['rect'])
            entry.setdefault('pdfTables',[]).append((role,region,table,automatic))


def compact(text):
    return re.sub(r'\s+','',text)


def match(text, region, table):
    # Match whole word runs only once. A manual transcription that changes
    # any table content cannot accidentally hide the edited text under a crop.
    needle = compact(''.join(table['lines']))
    offsets = [i for i,c in enumerate(text) if not c.isspace()]
    norm = compact(text)
    pos = norm.find(needle)
    if not needle or pos<0 or norm.find(needle,pos+1)>=0:
        return None
    start, end = offsets[pos], offsets[pos+len(needle)-1]+1
    if (start and not text[start-1].isspace()) or (end<len(text) and not text[end].isspace()) or ' / ' in text[start:end]:
        return None
    result = dict(start=start,end=end,mode='source',region=region)
    grid = table.get('grid')
    if grid and compact(''.join(''.join(row) for row in grid)) == needle:
        cells, cursor, chars = [], 0, 0
        for row in grid:
            cells.append([])
            for cell in row:
                chars += len(compact(cell))
                finish = offsets[pos+chars]-start if chars<len(needle) else end-start
                cells[-1].append([cursor,finish])
                cursor = finish
        result.update(mode='table',cells=cells)
    return result


def attach(question, entry):
    layouts = {}
    for role,region,table,automatic in entry.get('pdfTables',[]):
        if role == 'question' and question.get('questionSourceAfterAnswer'):
            continue
        zone = 'question' if role == 'question' else 'explanation'
        text = question['stem'] if role == 'question' else question.get('learnerExplanation',question['originalAnswerText'])
        result = match(text,region,table)
        if not result or any(t['start']<result['end'] and result['start']<t['end'] for t in layouts.get(zone,[])):
            if automatic:
                raise ValueError('표와 지문·보기의 경계를 원문에서 확인하세요.')
            continue
        layouts.setdefault(zone,[]).append(result)
    if layouts:
        question['sourceTables'] = {z:sorted(ts,key=lambda t:t['start']) for z,ts in layouts.items()}
