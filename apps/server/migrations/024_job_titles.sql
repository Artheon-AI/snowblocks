-- A search in a table finds job titles as well. Most links to a company have none.
CREATE INDEX contact_companies_titled ON contact_companies USING gin (fold(job_title) gin_trgm_ops)
    WHERE job_title IS NOT NULL;
