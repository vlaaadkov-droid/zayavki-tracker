-- Убираем тяжёлые base64-аватарки из auth.users.raw_user_meta_data (они хранятся в organization_members.avatar_url),
-- чтобы JWT-токен не превышал лимит HTTP-заголовка nginx (400 Request Header Or Cookie Too Large).
UPDATE auth.users
SET raw_user_meta_data = raw_user_meta_data - 'avatar_url'
WHERE raw_user_meta_data ? 'avatar_url'
  AND length(COALESCE(raw_user_meta_data ->> 'avatar_url', '')) > 500;
