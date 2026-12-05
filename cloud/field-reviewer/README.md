# VerdaTrace field reviewer

Install `requirements.txt` in a Python virtual environment and run `adk web` from this directory with Application Default Credentials, `GOOGLE_GENAI_USE_VERTEXAI=true`, and the project and model location configured. Use **What was flagged at Karnapur, and what evidence supports it?** to test the published evidence tool. Pass a report run UUID to test the sign-in handoff.

Deploy `field_reviewer` to Agent Runtime using the approved project and a dedicated service identity. Configure the identity as `VERDATRACE_FIELD_AGENT_IDENTITY` in the web deployment. The run status tool accepts an Enterprise-supplied reviewer identity only from that verified workload. The source comparison is public, while report content and approval remain in the signed-in VerdaTrace workspace. If the invocation does not supply an email, the agent returns the sign-in link.

Register the Runtime agent with a licensed Gemini Enterprise app and test it with a designated reviewer. The existing case search application does not verify the presence of a licensed app and registration. Follow the [Google Cloud registration guide](https://docs.cloud.google.com/gemini/enterprise/docs/register-and-manage-an-adk-agent).
