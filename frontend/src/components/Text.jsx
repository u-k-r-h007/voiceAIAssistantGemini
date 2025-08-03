import React from 'react'
import { useState } from 'react'
import axios from 'axios';

function Text() {
    const [loading,setLoading]=useState(false)
    const [input, setInput] = useState('')
    const [response, setResponse] = useState("")
console.log(input)
    const handleSubmit = async () => {
        const payload = {
            question: input
        }
        try {
            setLoading(true)
            const data=await axios.post("http://localhost:4000/content", payload)
            setResponse(data.data.result)
            setLoading(false)
            setInput("")
        } catch (error) {
            console.log(error)
            setLoading(false)
        }
    
    }
    if(loading){
        return (
            <div>
                <h3>Thinking........</h3>
            </div>
        )
    }
    return (
        <div>

            <div className='container'>
                <input type="text" onChange={(e) => { setInput(e.target.value) }} />
                <button onClick={handleSubmit}>Submit</button>
            </div>
            <div className='response'>
              <p>{response}</p>
            </div>
        </div>
    )
}

export default Text