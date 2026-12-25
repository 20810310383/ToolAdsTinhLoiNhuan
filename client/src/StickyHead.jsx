import { useEffect, useRef } from 'react';

// Bảng dài cuộn theo trang (không cuộn trong khung) mà vẫn giữ được 2 thứ:
// - dòng tiêu đề dính ngay dưới header trang
// - thanh kéo ngang dính ở đáy màn hình
// Dùng chung cho mọi <table> trong <main>. thead nằm trong khung cuộn ngang nên
// không tự "sticky" theo trang được, vì vậy phải dựng 1 bản sao position: fixed.

// Bề rộng từng cột, tính đúng cả tiêu đề nhiều dòng (rowSpan / colSpan)
function columnWidths(table) {
  const rows = [...table.tHead.rows, ...[...(table.tBodies[0]?.rows || [])].slice(0, 3)];
  const taken = [];
  const widths = [];
  rows.forEach((row, y) => {
    let x = 0;
    for (const cell of row.cells) {
      while (taken[y]?.[x]) x++;
      for (let dy = 0; dy < cell.rowSpan; dy++) {
        taken[y + dy] ||= [];
        for (let dx = 0; dx < cell.colSpan; dx++) taken[y + dy][x + dx] = true;
      }
      if (cell.colSpan === 1 && widths[x] === undefined) widths[x] = cell.getBoundingClientRect().width;
      x += cell.colSpan;
    }
  });
  return Array.from({ length: taken[0]?.length || 0 }, (_, i) => widths[i]);
}

const headCells = (root) => root.querySelectorAll('th, td');
const controls = (root) => [...root.querySelectorAll('button, input, .col-size')];

function makeHead(box, layer) {
  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  layer.append(el);
  const item = { el, table: null, sign: '' };

  // Thao tác trên bản sao được chuyển về đúng nút thật (sắp xếp, tích chọn, kéo đổi chỗ, kéo rộng cột)
  const twin = (node) => {
    const hit = node.closest('button, input, .col-size');
    return hit && { hit, real: controls(item.table.tHead)[controls(el).indexOf(hit)] };
  };
  el.addEventListener('click', (e) => {
    const t = twin(e.target);
    if (!t) return;
    e.preventDefault();
    if (!t.hit.matches('.col-size')) t.real?.click();
  });
  el.addEventListener('pointerdown', (e) => twin(e.target)?.real?.dispatchEvent(new PointerEvent('pointerdown', e)));
  el.addEventListener('dblclick', (e) => {
    const t = twin(e.target);
    if (t?.hit.matches('.col-size')) t.real?.dispatchEvent(new MouseEvent('dblclick', e));
  });
  el.addEventListener('scroll', () => { if (box.scrollLeft !== el.scrollLeft) box.scrollLeft = el.scrollLeft; });

  return item;
}

function drawHead(item, box, table, top) {
  const head = table.tHead;
  item.table = table;
  const widths = columnWidths(table);
  const width = table.getBoundingClientRect().width;
  const cells = headCells(head);
  const sign = [box.className, table.className, width, widths.join(),
    ...[...cells].map((c) => c.innerHTML + c.getAttribute('aria-sort') + c.colSpan + c.rowSpan),
    ...[...head.querySelectorAll('input')].map((i) => `${i.checked}${i.indeterminate}`)].join('|');

  if (sign !== item.sign) {
    item.sign = sign;
    const copy = document.createElement('table');
    copy.className = table.className;
    const cols = document.createElement('colgroup');
    for (const w of widths) {
      const col = document.createElement('col');
      if (w) col.style.width = `${w}px`;
      cols.append(col);
    }
    copy.style.setProperty('width', `${width}px`, 'important');
    copy.style.setProperty('min-width', '0', 'important');
    copy.append(cols, head.cloneNode(true));
    item.el.className = `${box.className} rp-headfix`;
    item.el.replaceChildren(copy);
  }

  // Chép class/style (hiệu ứng khi kéo đổi cột) mà không dựng lại bản sao
  headCells(item.el).forEach((c, i) => {
    if (c.className !== cells[i].className) c.className = cells[i].className;
    if (c.style.cssText !== cells[i].style.cssText) c.style.cssText = cells[i].style.cssText;
  });

  const r = box.getBoundingClientRect();
  Object.assign(item.el.style, { display: 'block', top: `${top}px`, left: `${r.left}px`, width: `${r.width}px` });
  if (item.el.scrollLeft !== box.scrollLeft) item.el.scrollLeft = box.scrollLeft;
}

function makeBar(box, layer) {
  const el = document.createElement('div');
  el.className = 'hbar';
  el.setAttribute('aria-hidden', 'true');
  el.tabIndex = -1;
  el.append(document.createElement('div'));
  el.addEventListener('scroll', () => { if (box.scrollLeft !== el.scrollLeft) box.scrollLeft = el.scrollLeft; });
  layer.append(el);
  return el;
}

function drawBar(el, box, floor) {
  const r = box.getBoundingClientRect();
  Object.assign(el.style, { display: 'block', bottom: `${window.innerHeight - floor}px`, left: `${r.left}px`, width: `${r.width}px` });
  el.firstChild.style.width = `${box.scrollWidth + el.clientWidth - box.clientWidth}px`;
  if (el.scrollLeft !== box.scrollLeft) el.scrollLeft = box.scrollLeft;
}

export default function StickyHead() {
  const ref = useRef(null);

  useEffect(() => {
    const layer = ref.current;
    const main = layer.closest('main');
    const items = new Map(); // khung bảng -> { head, bar }
    let frame = 0;

    const drop = (box) => {
      const it = items.get(box);
      it.head?.el.remove();
      it.bar?.remove();
      items.delete(box);
    };

    const update = () => {
      frame = 0;
      const top = document.querySelector('header')?.getBoundingClientRect().bottom || 0;
      const pick = document.querySelector('.pick-bar')?.getBoundingClientRect();
      const floor = pick && pick.height && pick.top < window.innerHeight ? pick.top - 4 : window.innerHeight;
      const seen = new Set();

      for (const table of main.querySelectorAll('table')) {
        const box = table.parentElement;
        if (!table.tHead || layer.contains(table)) continue;
        if (box.scrollHeight > box.clientHeight + 1) continue; // khung tự cuộn dọc thì đã có sticky riêng
        seen.add(box);
        const it = items.get(box) || {};
        items.set(box, it);
        const r = box.getBoundingClientRect();
        const headHeight = table.tHead.offsetHeight;

        if (headHeight && r.top < top && r.bottom > top + headHeight + 40) {
          it.head ||= makeHead(box, layer);
          drawHead(it.head, box, table, top);
        } else if (it.head) it.head.el.style.display = 'none';

        if (box.scrollWidth > box.clientWidth + 1 && r.bottom > floor && r.top < floor - 80) {
          it.bar ||= makeBar(box, layer);
          drawBar(it.bar, box, floor);
        } else if (it.bar) it.bar.style.display = 'none';
      }
      for (const box of [...items.keys()]) if (!seen.has(box)) drop(box);
    };

    const schedule = () => { frame ||= requestAnimationFrame(update); };
    const watch = new MutationObserver((list) => { if (list.some((m) => !layer.contains(m.target))) schedule(); });
    watch.observe(main, { childList: true, subtree: true, attributes: true, characterData: true });
    const size = new ResizeObserver(schedule);
    size.observe(main);
    document.addEventListener('scroll', schedule, true); // cả cuộn trang lẫn kéo ngang trong bảng
    window.addEventListener('resize', schedule);
    schedule();

    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
      size.disconnect();
      document.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      for (const box of [...items.keys()]) drop(box);
    };
  }, []);

  return <div ref={ref} />;
}
