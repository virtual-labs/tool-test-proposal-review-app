-- Keeps the order people see lists in. The sheet showed users, proposals and completed
-- reviews in row order, and several screens rely on that order (for example, which of two
-- equally scored proposals is listed first). Each new row gets the next number, the same
-- as a new row added to the bottom of the sheet. The import inserts rows in sheet order.

alter table core.users add column list_order bigint generated always as identity;
alter table core.proposals add column list_order bigint generated always as identity;
alter table review.reviews add column list_order bigint generated always as identity;

create unique index users_list_order_key on core.users (list_order);
create unique index proposals_list_order_key on core.proposals (list_order);
create unique index reviews_list_order_key on review.reviews (list_order);
