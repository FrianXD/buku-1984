import { db } from './db.js';

export function findBook(id) {
  return db.books.find((book) => book.id === id) || null;
}

export function findEntry(id) {
  return db.entries.find((entry) => entry.id === id) || null;
}

export function userById(id) {
  return db.users.find((user) => user.id === id) || null;
}

export function canReadBook(user, book) {
  if (!user || !book) return false;
  return user.role === 'admin' || book.ownerId === user.id || book.visibility === 'public';
}

export function canWriteBook(user, book) {
  if (!user || !book) return false;
  return user.role === 'admin' || book.ownerId === user.id;
}

export function canManageBook(user, book) {
  return canWriteBook(user, book);
}

export function canEditEntry(user, entry) {
  if (!user || !entry) return false;
  if (user.role === 'admin' || entry.authorId === user.id) return true;
  const book = findBook(entry.bookId);
  return Boolean(book && book.ownerId === user.id);
}

export function visibleBooks(user) {
  return db.books.filter((book) => canReadBook(user, book));
}

export function isAdmin(user) {
  return Boolean(user && user.role === 'admin');
}
