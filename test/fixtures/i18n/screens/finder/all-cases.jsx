import { useState } from 'react';

export function InlineFixture() {
    const [, setStatus] = useState('');
    const [, setStage] = useState('');
    const copy = {
        label: 'Object label',
        title: `Object title`,
        placeholder: 'Object placeholder',
        'aria-label': 'Object aria label',
        alt: 'Object alt text',
        description: 'Object description',
        ['message']: 'Object message',
    };
    setStatus('State setter text');
    setStatus(`State setter template`);
    setStage('review');
    setStage('wait-index');
    const failure = new Error('Visible error text');

    return (
        <section aria-label="Section label">
            Visible JSX text
            <input title="Attribute title" />
            <input title={'Single expression title'} />
            <input title={"Double expression title"} />
            <input title={`Template attribute title`} />
            <input label="Field label" />
            <input placeholder="Field placeholder" />
            <img alt="Image description" />
            <aside description="Aside description" message="Aside message" />
            {copy.label}{failure.message}
        </section>
    );
}
